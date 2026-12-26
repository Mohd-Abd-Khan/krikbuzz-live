import { Router } from 'express';
import { z } from 'zod';
import { MatchModel } from '../db/models/Match.js';
import { PredictionModel } from '../db/models/Prediction.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { getLeaderboard, submitPrediction } from '../services/predictions.js';

export const predictionsRouter = Router({ mergeParams: true });

const PredictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

// POST /api/matches/:id/predictions
predictionsRouter.post(
  '/predictions',
  requireAuth,
  validateBody(PredictionSchema),
  async (req, res, next) => {
    try {
      const matchId = (req.params as { id: string }).id.trim();
      const body = req.body as z.infer<typeof PredictionSchema>;

      const prediction = await submitPrediction({
        matchId,
        userId: req.user!.id,
        userName: req.user!.name,
        innings: body.innings,
        over: body.over,
        bucket: body.bucket,
      });

      res.status(201).json({
        prediction: {
          id: prediction._id.toString(),
          matchId: prediction.matchId,
          cycle: prediction.cycle,
          innings: prediction.innings,
          over: prediction.over,
          bucket: prediction.bucket,
          status: prediction.status,
          points: prediction.points,
          createdAt: prediction.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/matches/:id/predictions/me — authenticated fan's predictions for current match cycle
predictionsRouter.get('/predictions/me', requireAuth, async (req, res, next) => {
  try {
    const matchId = (req.params as { id: string }).id.trim();
    const match = await MatchModel.findOne({ matchId }).select('cycle').lean();
    if (!match) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    const items = await PredictionModel.find({
      matchId,
      userId: req.user!.id,
      cycle: match.cycle,
    })
      .sort({ innings: -1, over: -1 })
      .lean();

    res.json({
      predictions: items.map((p) => ({
        id: p._id.toString(),
        matchId: p.matchId,
        cycle: p.cycle,
        innings: p.innings,
        over: p.over,
        bucket: p.bucket,
        actualRuns: p.actualRuns,
        actualBucket: p.actualBucket,
        points: p.points,
        status: p.status,
        createdAt: p.createdAt,
        scoredAt: p.scoredAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/leaderboard
predictionsRouter.get('/leaderboard', async (req, res, next) => {
  try {
    const matchId = (req.params as { id: string }).id.trim();
    const exists = await MatchModel.exists({ matchId });
    if (!exists) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    const leaderboard = await getLeaderboard(matchId);
    res.json({ leaderboard });
  } catch (err) {
    next(err);
  }
});
