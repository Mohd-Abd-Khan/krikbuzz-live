import { BallModel } from '../db/models/Ball.js';
import { MatchModel } from '../db/models/Match.js';
import {
  type IPrediction,
  type PredictionBucket,
  PredictionModel,
} from '../db/models/Prediction.js';
import { AppError } from '../middleware/errorHandler.js';
import { logger } from '../utils/logger.js';
import { wsHub } from './wsHub.js';

export const BUCKET_ORDER: readonly PredictionBucket[] = ['0-5', '6-10', '11+'] as const;

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function calculatePredictionPoints(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const pIdx = BUCKET_ORDER.indexOf(predicted);
  const aIdx = BUCKET_ORDER.indexOf(actual);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

/**
 * Computes the EXACT next unstarted 1-based over in the current innings.
 * Returns null if all overs in the current innings have already started.
 */
export async function getExpectedNextOver(params: {
  matchId: string;
  cycle: number;
  innings: number;
  oversPerInnings: number;
}): Promise<number | null> {
  const innBalls = await BallModel.find({
    matchId: params.matchId,
    cycle: params.cycle,
    innings: params.innings,
  })
    .select('over isLegal')
    .lean();

  let legalBalls = 0;
  const startedOvers = new Set<number>();
  for (const b of innBalls) {
    if (b.isLegal) legalBalls += 1;
    startedOvers.add(b.over);
  }

  let candidate = Math.floor(legalBalls / 6) + 1;
  while (startedOvers.has(candidate) && candidate <= params.oversPerInnings) {
    candidate += 1;
  }

  return candidate <= params.oversPerInnings ? candidate : null;
}

export async function submitPrediction(params: {
  matchId: string;
  userId: string;
  userName: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
}): Promise<IPrediction> {
  const match = await MatchModel.findOne({ matchId: params.matchId }).lean();
  if (!match) {
    throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
  }

  if (params.over < 1 || params.over > match.oversPerInnings) {
    throw new AppError(
      400,
      `Over must be between 1 and ${match.oversPerInnings}`,
      'INVALID_OVER',
    );
  }

  // Strictly require current active innings (neither past nor future innings allowed)
  if (params.innings !== match.currentInnings) {
    throw new AppError(
      409,
      `Predictions must target the active innings (${match.currentInnings}).`,
      'INVALID_INNINGS',
    );
  }

  // Check if target over has already started (locked)
  const existingBall = await BallModel.exists({
    matchId: params.matchId,
    cycle: match.cycle,
    innings: params.innings,
    over: params.over,
  });

  if (existingBall) {
    throw new AppError(
      409,
      `Predictions for innings ${params.innings}, over ${params.over} are locked because the over has already begun.`,
      'PREDICTION_LOCKED',
    );
  }

  // Enforce predicting ONLY the exact next upcoming over (prevent arbitrary future-over predictions)
  const expectedNextOver = await getExpectedNextOver({
    matchId: params.matchId,
    cycle: match.cycle,
    innings: match.currentInnings,
    oversPerInnings: match.oversPerInnings,
  });

  if (expectedNextOver === null) {
    throw new AppError(
      409,
      `All overs in innings ${match.currentInnings} have already started.`,
      'PREDICTION_LOCKED',
    );
  }

  if (params.over !== expectedNextOver) {
    throw new AppError(
      409,
      `Predictions must target the next upcoming over (innings ${match.currentInnings}, over ${expectedNextOver}).`,
      'INVALID_TARGET_OVER',
    );
  }

  // Also check duplicate explicitly for a clean 409 error message (unique DB index enforces this atomically too)
  const existingPred = await PredictionModel.findOne({
    matchId: params.matchId,
    cycle: match.cycle,
    userId: params.userId,
    innings: params.innings,
    over: params.over,
  }).lean();

  if (existingPred) {
    throw new AppError(
      409,
      `You already submitted a prediction for innings ${params.innings}, over ${params.over}.`,
      'DUPLICATE_PREDICTION',
    );
  }

  const created = await PredictionModel.create({
    matchId: params.matchId,
    cycle: match.cycle,
    userId: params.userId,
    userName: params.userName,
    innings: params.innings,
    over: params.over,
    bucket: params.bucket,
    status: 'pending',
    points: 0,
  });

  return created;
}

export async function scoreCompletedOver(params: {
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
}): Promise<{ scoredCount: number; actualRuns: number; actualBucket: PredictionBucket }> {
  const overBalls = await BallModel.find({
    matchId: params.matchId,
    cycle: params.cycle,
    innings: params.innings,
    over: params.over,
  })
    .select('totalRuns')
    .lean();

  const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
  const actualBucket = runsToBucket(actualRuns);

  const pending = await PredictionModel.find({
    matchId: params.matchId,
    cycle: params.cycle,
    innings: params.innings,
    over: params.over,
    status: 'pending',
  })
    .select('_id bucket')
    .lean();

  if (pending.length === 0) {
    return { scoredCount: 0, actualRuns, actualBucket };
  }

  const now = new Date();
  let newlyScored = 0;

  // Atomic per-prediction update guards against double scoring under concurrent execution
  await Promise.all(
    pending.map(async (pred) => {
      const updated = await PredictionModel.updateOne(
        { _id: pred._id, status: 'pending' },
        {
          $set: {
            actualRuns,
            actualBucket,
            points: calculatePredictionPoints(pred.bucket, actualBucket),
            status: 'scored',
            scoredAt: now,
          },
        },
      );
      if (updated.modifiedCount > 0) {
        newlyScored += 1;
      }
    }),
  );

  if (newlyScored === 0) {
    return { scoredCount: 0, actualRuns, actualBucket };
  }

  logger.info('Scored over predictions', {
    matchId: params.matchId,
    innings: params.innings,
    over: params.over,
    actualRuns,
    actualBucket,
    scoredCount: newlyScored,
  });

  const leaderboard = await getLeaderboard(params.matchId);
  wsHub.broadcast(params.matchId, {
    type: 'leaderboard',
    innings: params.innings,
    over: params.over,
    actualRuns,
    actualBucket,
    leaderboard,
  });

  return { scoredCount: newlyScored, actualRuns, actualBucket };
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  totalPoints: number;
  correctPredictions: number;
  adjacentPredictions: number;
  totalScored: number;
  recentPoints: number[];
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const scored = await PredictionModel.find({ matchId, status: 'scored' })
    .sort({ scoredAt: -1 })
    .lean();

  const map = new Map<
    string,
    {
      userId: string;
      userName: string;
      totalPoints: number;
      correctPredictions: number;
      adjacentPredictions: number;
      totalScored: number;
      recentPoints: number[];
    }
  >();

  for (const p of scored) {
    let entry = map.get(p.userId);
    if (!entry) {
      entry = {
        userId: p.userId,
        userName: p.userName,
        totalPoints: 0,
        correctPredictions: 0,
        adjacentPredictions: 0,
        totalScored: 0,
        recentPoints: [],
      };
      map.set(p.userId, entry);
    }
    entry.totalPoints += p.points;
    entry.totalScored += 1;
    if (p.points === 10) entry.correctPredictions += 1;
    if (p.points === 3) entry.adjacentPredictions += 1;
    if (entry.recentPoints.length < 5) {
      entry.recentPoints.push(p.points);
    }
  }

  const sorted = Array.from(map.values()).sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.correctPredictions !== a.correctPredictions) {
      return b.correctPredictions - a.correctPredictions;
    }
    return a.userName.localeCompare(b.userName);
  });

  return sorted.map((entry, idx) => ({
    rank: idx + 1,
    ...entry,
  }));
}
