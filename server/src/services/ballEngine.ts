import {
  BallModel,
  type ExtraType,
  type IWicketInfo,
  type WicketType,
} from '../db/models/Ball.js';
import { getNextSequence } from '../db/models/Counter.js';
import { type IMatch, MatchModel } from '../db/models/Match.js';
import { DEMO_MATCH_ID, DEMO_MATCH_SEED, pickBowlers } from '../utils/cricketData.js';
import { logger } from '../utils/logger.js';
import { commentaryQueue } from './ai/commentary.js';
import { generateAndPersistInningsSummary } from './ai/inningsSummary.js';
import { scoreCompletedOver } from './predictions.js';
import {
  type BallLike,
  computeMatchScoreboard,
  type MatchScoreboard,
  serializeBall,
} from './scoring.js';
import { wsHub } from './wsHub.js';

export interface ControlledBallInput {
  batterRuns?: number;
  extras?: number;
  extraType?: ExtraType;
  isWicket?: boolean;
  wicketType?: WicketType;
  fielder?: string;
}

export interface GeneratedBallOutcome {
  ball: BallLike;
  scoreboard: MatchScoreboard;
  overCompleted: boolean;
  inningsChanged: boolean;
  cycleRolledOver: boolean;
}

// Per-match mutex chain to prevent overlapping state transitions within the same match
const matchLocks = new Map<string, Promise<unknown>>();

function withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
  const prev = matchLocks.get(matchId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  matchLocks.set(matchId, next);
  return next.finally(() => {
    if (matchLocks.get(matchId) === next) {
      matchLocks.delete(matchId);
    }
  });
}

function chooseRandomOutcome(): Required<Pick<ControlledBallInput, 'batterRuns' | 'extras' | 'extraType' | 'isWicket'>> & {
  wicketType?: WicketType;
} {
  const roll = Math.random();
  // Realistic T20 delivery probability distribution
  if (roll < 0.055) {
    const types: WicketType[] = ['caught', 'bowled', 'lbw', 'caught', 'runout', 'stumped'];
    const wicketType = types[Math.floor(Math.random() * types.length)];
    return { batterRuns: 0, extras: 0, extraType: 'none', isWicket: true, wicketType };
  }
  if (roll < 0.095) {
    return { batterRuns: 0, extras: 1, extraType: 'wide', isWicket: false };
  }
  if (roll < 0.115) {
    const bat = Math.random() < 0.5 ? 0 : Math.random() < 0.7 ? 1 : 4;
    return { batterRuns: bat, extras: 1, extraType: 'noball', isWicket: false };
  }
  if (roll < 0.13) {
    const e = Math.random() < 0.75 ? 1 : 4;
    return { batterRuns: 0, extras: e, extraType: Math.random() < 0.5 ? 'bye' : 'legbye', isWicket: false };
  }
  if (roll < 0.38) {
    return { batterRuns: 0, extras: 0, extraType: 'none', isWicket: false };
  }
  if (roll < 0.70) {
    return { batterRuns: 1, extras: 0, extraType: 'none', isWicket: false };
  }
  if (roll < 0.80) {
    return { batterRuns: 2, extras: 0, extraType: 'none', isWicket: false };
  }
  if (roll < 0.82) {
    return { batterRuns: 3, extras: 0, extraType: 'none', isWicket: false };
  }
  if (roll < 0.93) {
    return { batterRuns: 4, extras: 0, extraType: 'none', isWicket: false };
  }
  return { batterRuns: 6, extras: 0, extraType: 'none', isWicket: false };
}

export async function ensureDemoMatchExists(): Promise<IMatch> {
  const existing = await MatchModel.findOne({ matchId: DEMO_MATCH_ID });
  if (existing) {
    if (existing.status !== 'live') {
      existing.status = 'live';
      await existing.save();
    }
    return existing;
  }

  const created = await MatchModel.create({
    ...DEMO_MATCH_SEED,
    lastSeq: 0,
  });
  logger.info('Initialized demo match', { matchId: DEMO_MATCH_ID });
  return created;
}

export async function generateNextBall(
  matchId: string,
  controlled?: ControlledBallInput,
): Promise<GeneratedBallOutcome> {
  return withMatchLock(matchId, async () => {
    const match = await MatchModel.findOne({ matchId });
    if (!match) {
      throw new Error(`Match "${matchId}" not found`);
    }

    const cycleBallsRaw = await BallModel.find({ matchId, cycle: match.cycle })
      .sort({ seq: 1 })
      .lean();
    const cycleBalls = cycleBallsRaw.map(serializeBall);

    const innBalls = cycleBalls.filter((b) => b.innings === match.currentInnings);
    const battingSquad =
      match.battingTeam === match.teamA.name ? match.teamA.squad : match.teamB.squad;
    const bowlingSquad =
      match.bowlingTeam === match.teamA.name ? match.teamA.squad : match.teamB.squad;
    const bowlers = pickBowlers(bowlingSquad);

    // Derive current crease state from persisted balls
    let legalCount = 0;
    let wickets = 0;
    const outPlayers = new Set<string>();
    const activePair: [string, string] = [
      battingSquad[0] ?? 'Batter 1',
      battingSquad[1] ?? 'Batter 2',
    ];
    let nextBatterIdx = 2;

    for (const b of innBalls) {
      if (b.isLegal) {
        legalCount += 1;
      }
      const runsThatSwap =
        b.extraType === 'wide'
          ? Math.max(0, b.extras - 1)
          : b.extraType === 'bye' || b.extraType === 'legbye'
            ? b.extras
            : b.batterRuns;

      if (runsThatSwap % 2 === 1) {
        [activePair[0], activePair[1]] = [activePair[1], activePair[0]];
      }

      if (b.isWicket && b.wicket) {
        wickets += 1;
        outPlayers.add(b.wicket.playerOut);
        const replacement =
          battingSquad[nextBatterIdx] ?? `Batter ${nextBatterIdx + 1}`;
        nextBatterIdx += 1;
        if (activePair[0] === b.wicket.playerOut) {
          activePair[0] = replacement;
        } else if (activePair[1] === b.wicket.playerOut) {
          activePair[1] = replacement;
        }
      }

      if (b.isLegal && legalCount % 6 === 0) {
        [activePair[0], activePair[1]] = [activePair[1], activePair[0]];
      }
    }

    const over = Math.floor(legalCount / 6) + 1; // 1-based over
    const legalInOver = legalCount % 6;
    const bowler = bowlers[(over - 1) % bowlers.length] ?? bowlingSquad[0] ?? 'Bowler 1';
    const batter = activePair[0];
    const nonStriker = activePair[1];

    const outcome = controlled
      ? {
          batterRuns: controlled.batterRuns ?? 0,
          extras:
            controlled.extras ??
            (controlled.extraType === 'wide' || controlled.extraType === 'noball' ? 1 : 0),
          extraType: controlled.extraType ?? ('none' as ExtraType),
          isWicket: Boolean(controlled.isWicket),
          wicketType: controlled.wicketType ?? ('caught' as WicketType),
          fielder: controlled.fielder,
        }
      : { ...chooseRandomOutcome(), fielder: undefined };

    const isLegal = outcome.extraType !== 'wide' && outcome.extraType !== 'noball';
    const ballNumberInOver = isLegal ? legalInOver + 1 : legalInOver + 1;
    const totalRuns = outcome.batterRuns + outcome.extras;

    let wicket: IWicketInfo | null = null;
    if (outcome.isWicket) {
      const fielder =
        outcome.fielder ??
        bowlingSquad[Math.floor(Math.random() * bowlingSquad.length)] ??
        'Fielder';
      wicket = {
        playerOut: batter,
        type: outcome.wicketType ?? 'caught',
        ...(outcome.wicketType === 'caught' ||
        outcome.wicketType === 'runout' ||
        outcome.wicketType === 'stumped'
          ? { fielder }
          : {}),
      };
    }

    // Atomic sequence number allocation
    const seq = await getNextSequence(matchId);

    // 1. PERSIST BEFORE BROADCAST (strict guarantee)
    const createdDoc = await BallModel.create({
      matchId,
      cycle: match.cycle,
      innings: match.currentInnings,
      seq,
      over,
      ball: ballNumberInOver,
      batter,
      nonStriker,
      bowler,
      batterRuns: outcome.batterRuns,
      extras: outcome.extras,
      totalRuns,
      extraType: outcome.extraType,
      isWicket: outcome.isWicket,
      wicket,
      isLegal,
      commentary: '',
      timestamp: new Date(),
    });

    const serializedBall = serializeBall(createdDoc);
    const updatedCycleBalls = [...cycleBalls, serializedBall];
    const newLegalCount = legalCount + (isLegal ? 1 : 0);
    const newWickets = wickets + (outcome.isWicket ? 1 : 0);
    const overCompleted = isLegal && newLegalCount % 6 === 0;

    // Check innings / match completion transitions
    let inningsChanged = false;
    let cycleRolledOver = false;
    const maxLegalBalls = match.oversPerInnings * 6;
    const inningsDone = newLegalCount >= maxLegalBalls || newWickets >= 10;

    let inn1Total = 0;
    if (match.currentInnings === 2) {
      inn1Total = updatedCycleBalls
        .filter((b) => b.innings === 1)
        .reduce((sum, b) => sum + b.totalRuns, 0);
    }
    const inn2Total = updatedCycleBalls
      .filter((b) => b.innings === 2)
      .reduce((sum, b) => sum + b.totalRuns, 0);
    const targetChased = match.currentInnings === 2 && inn2Total > inn1Total;

    const completedInnings = match.currentInnings;
    const completedCycle = match.cycle;
    const completedBattingTeam = match.battingTeam;
    const completedBowlingTeam = match.bowlingTeam;

    match.lastSeq = seq;
    match.status = 'live';

    if (targetChased || (inningsDone && match.currentInnings === 2)) {
      const winner =
        inn2Total > inn1Total
          ? match.battingTeam
          : inn1Total > inn2Total
            ? match.bowlingTeam
            : 'Match tied';
      match.statusNote = `Cycle ${match.cycle} complete: ${winner}. Next demo match underway.`;
      // Keep demo match running indefinitely by rolling to the next cycle
      if (matchId === DEMO_MATCH_ID) {
        match.cycle += 1;
        match.currentInnings = 1;
        const swap = match.cycle % 2 === 0;
        match.battingTeam = swap ? match.teamB.name : match.teamA.name;
        match.bowlingTeam = swap ? match.teamA.name : match.teamB.name;
        cycleRolledOver = true;
      } else {
        match.status = 'completed';
      }
    } else if (inningsDone && match.currentInnings === 1) {
      match.currentInnings = 2;
      const oldBat = match.battingTeam;
      match.battingTeam = match.bowlingTeam;
      match.bowlingTeam = oldBat;
      const inn1Runs = updatedCycleBalls
        .filter((b) => b.innings === 1)
        .reduce((sum, b) => sum + b.totalRuns, 0);
      match.statusNote = `${match.battingTeam} need ${inn1Runs + 1} runs to win`;
      inningsChanged = true;
    }

    await match.save();

    // Compute fresh authoritative scoreboard for immediate broadcast
    const scoreboard = computeMatchScoreboard({
      matchId: match.matchId,
      cycle: completedCycle,
      currentInnings: inningsChanged ? 1 : match.currentInnings,
      battingTeam: inningsChanged ? match.bowlingTeam : match.battingTeam,
      bowlingTeam: inningsChanged ? match.battingTeam : match.bowlingTeam,
      status: match.status,
      oversPerInnings: match.oversPerInnings,
      balls: updatedCycleBalls,
      lastSeq: seq,
    });

    // 2. BROADCAST IMMEDIATELY (non-blocking w.r.t. AI commentary)
    wsHub.broadcast(matchId, {
      type: 'ball',
      ...serializedBall,
      scoreboard,
      statusNote: match.statusNote,
      nextCycle: cycleRolledOver ? match.cycle : undefined,
      nextInnings: inningsChanged ? match.currentInnings : undefined,
    });

    // 2b. Synchronize innings / cycle transitions immediately with a single authoritative event
    if (inningsChanged || cycleRolledOver) {
      const transitionScoreboard = computeMatchScoreboard({
        matchId: match.matchId,
        cycle: match.cycle,
        currentInnings: match.currentInnings,
        battingTeam: match.battingTeam,
        bowlingTeam: match.bowlingTeam,
        status: match.status,
        oversPerInnings: match.oversPerInnings,
        balls: cycleRolledOver ? [] : updatedCycleBalls,
        lastSeq: seq,
      });

      wsHub.broadcast(matchId, {
        type: 'innings_change',
        matchId: match.matchId,
        cycle: match.cycle,
        innings: match.currentInnings,
        battingTeam: match.battingTeam,
        bowlingTeam: match.bowlingTeam,
        statusNote: match.statusNote,
        target: transitionScoreboard.target,
        scoreboard: transitionScoreboard,
      });
    }

    // 3. Score predictions if an over just completed (or innings ended mid-over)
    if (overCompleted || inningsDone || targetChased) {
      void scoreCompletedOver({
        matchId,
        cycle: completedCycle,
        innings: completedInnings,
        over,
      }).catch((err: unknown) => {
        logger.error('Failed to score completed over', {
          matchId,
          over,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }

    // 3b. Generate & persist 3-highlight AI innings summary ONLY when an innings ends (G2)
    if (inningsChanged || cycleRolledOver || (inningsDone && completedInnings === 2) || targetChased) {
      void generateAndPersistInningsSummary({
        matchId,
        cycle: completedCycle,
        innings: completedInnings,
        battingTeam: completedBattingTeam,
        bowlingTeam: completedBowlingTeam,
        oversPerInnings: match.oversPerInnings,
      }).catch((err: unknown) => {
        logger.error('Failed to generate innings summary', {
          matchId,
          innings: completedInnings,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }

    // 4. Enqueue async AI commentary generation (NEVER blocks ball feed)
    commentaryQueue.enqueue(serializedBall);

    return {
      ball: serializedBall,
      scoreboard,
      overCompleted,
      inningsChanged,
      cycleRolledOver,
    };
  });
}

export async function getMatchScoreboardFromDb(matchId: string): Promise<{
  match: IMatch;
  scoreboard: MatchScoreboard;
} | null> {
  const match = await MatchModel.findOne({ matchId });
  if (!match) return null;
  const ballsRaw = await BallModel.find({ matchId, cycle: match.cycle })
    .sort({ seq: 1 })
    .lean();
  const scoreboard = computeMatchScoreboard({
    matchId: match.matchId,
    cycle: match.cycle,
    currentInnings: match.currentInnings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    status: match.status,
    oversPerInnings: match.oversPerInnings,
    balls: ballsRaw.map(serializeBall),
    lastSeq: match.lastSeq,
  });
  return { match, scoreboard };
}
