import { Router } from 'express';
import { z } from 'zod';
import { BallModel } from '../db/models/Ball.js';
import { CommentaryModel } from '../db/models/Commentary.js';
import { MatchModel } from '../db/models/Match.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { generateWithAi, resolveAiProvider } from '../services/ai/provider.js';
import {
  type ControlledBallInput,
  generateNextBall,
  getMatchScoreboardFromDb,
} from '../services/ballEngine.js';
import { serializeBall } from '../services/scoring.js';

export const matchesRouter = Router();

const SimulateBallSchema = z
  .object({
    batterRuns: z.number().int().min(0).max(6).optional(),
    extras: z.number().int().min(0).max(5).optional(),
    extraType: z.enum(['none', 'wide', 'noball', 'bye', 'legbye']).optional(),
    isWicket: z.boolean().optional(),
    wicketType: z.enum(['bowled', 'caught', 'lbw', 'runout', 'stumped', 'hitwicket']).optional(),
    fielder: z.string().trim().max(60).optional(),
  })
  .optional()
  .default({});

// GET /api/matches — returns available matches including always-live `demo` match
matchesRouter.get('/', async (_req, res, next) => {
  try {
    const matches = await MatchModel.find().sort({ updatedAt: -1 }).lean();

    const enriched = await Promise.all(
      matches.map(async (m) => {
        const result = await getMatchScoreboardFromDb(m.matchId);
        return {
          matchId: m.matchId,
          title: m.title,
          series: m.series,
          venue: m.venue,
          format: m.format,
          oversPerInnings: m.oversPerInnings,
          teamA: m.teamA,
          teamB: m.teamB,
          status: m.status,
          cycle: m.cycle,
          currentInnings: m.currentInnings,
          battingTeam: m.battingTeam,
          bowlingTeam: m.bowlingTeam,
          lastSeq: m.lastSeq,
          toss: m.toss,
          statusNote: m.statusNote,
          scoreboard: result?.scoreboard ?? null,
          updatedAt: m.updatedAt,
        };
      }),
    );

    res.json({ matches: enriched });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id — full match metadata + authoritative scoreboard
matchesRouter.get('/:id', async (req, res, next) => {
  try {
    const matchId = req.params.id.trim();
    const result = await getMatchScoreboardFromDb(matchId);
    if (!result) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    const { match, scoreboard } = result;
    res.json({
      match: {
        matchId: match.matchId,
        title: match.title,
        series: match.series,
        venue: match.venue,
        format: match.format,
        oversPerInnings: match.oversPerInnings,
        teamA: match.teamA,
        teamB: match.teamB,
        status: match.status,
        cycle: match.cycle,
        currentInnings: match.currentInnings,
        battingTeam: match.battingTeam,
        bowlingTeam: match.bowlingTeam,
        lastSeq: match.lastSeq,
        toss: match.toss,
        statusNote: match.statusNote,
        aiProvider: resolveAiProvider().provider,
      },
      scoreboard,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/balls?since=:seq — mandatory exact contract
matchesRouter.get('/:id/balls', async (req, res, next) => {
  try {
    const matchId = req.params.id.trim();
    const matchExists = await MatchModel.exists({ matchId });
    if (!matchExists) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    const rawSince = req.query.since;
    let since = 0;
    if (rawSince !== undefined) {
      const parsed = Number(rawSince);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new AppError(400, 'Query parameter "since" must be a non-negative integer', 'INVALID_QUERY');
      }
      since = Math.floor(parsed);
    }

    const docs = await BallModel.find({ matchId, seq: { $gt: since } })
      .sort({ seq: 1 })
      .lean();

    res.json({
      balls: docs.map(serializeBall),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/commentary — persisted AI commentary entries
matchesRouter.get('/:id/commentary', async (req, res, next) => {
  try {
    const matchId = req.params.id.trim();
    const items = await CommentaryModel.find({ matchId })
      .sort({ seq: -1 })
      .limit(100)
      .lean();

    res.json({ commentary: items });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/summary — bonus AI innings summary with 3 grounded highlights
matchesRouter.get('/:id/summary', async (req, res, next) => {
  try {
    const matchId = req.params.id.trim();
    const result = await getMatchScoreboardFromDb(matchId);
    if (!result) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }
    const { scoreboard } = result;
    const active = scoreboard.active;

    if (active.totalDeliveries === 0) {
      res.json({
        highlights: ['Match is ready to start — waiting for the first delivery.'],
        source: 'fallback',
      });
      return;
    }

    const topBatter = [...active.batters].sort((a, b) => b.runs - a.runs)[0];
    const topBowler = [...active.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
    const fallbackHighlights = [
      `${scoreboard.battingTeam} are ${active.totalRuns}/${active.wickets} in ${active.overs} overs (RR ${active.runRate}).`,
      topBatter
        ? `Top scorer: ${topBatter.name} with ${topBatter.runs} (${topBatter.balls}b, ${topBatter.fours}x4, ${topBatter.sixes}x6).`
        : 'Batting innings underway.',
      topBowler
        ? `Best bowling so far: ${topBowler.name} (${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} ov).`
        : 'Bowling attack rotating tightly.',
    ];

    const aiSummary = await generateWithAi({
      systemPrompt:
        'Provide exactly 3 concise cricket innings highlights grounded ONLY in the supplied JSON stats. Return a JSON array of 3 strings.',
      userPrompt: JSON.stringify({
        battingTeam: scoreboard.battingTeam,
        runs: active.totalRuns,
        wickets: active.wickets,
        overs: active.overs,
        runRate: active.runRate,
        topBatter,
        topBowler,
      }),
      maxTokens: 150,
      temperature: 0.2,
    });

    if (aiSummary?.text) {
      try {
        const matchArr = aiSummary.text.match(/\[[\s\S]*\]/);
        if (matchArr) {
          const parsed = JSON.parse(matchArr[0]) as unknown;
          if (Array.isArray(parsed) && parsed.length === 3 && parsed.every((i) => typeof i === 'string')) {
            res.json({ highlights: parsed, source: 'ai', provider: aiSummary.provider });
            return;
          }
        }
      } catch {
        // Fallback below
      }
    }

    res.json({ highlights: fallbackHighlights, source: 'fallback' });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/simulate — admin-only controlled ball generation
matchesRouter.post(
  '/:id/simulate',
  requireAuth,
  requireAdmin,
  validateBody(SimulateBallSchema),
  async (req, res, next) => {
    try {
      const matchId = req.params.id.trim();
      const matchExists = await MatchModel.exists({ matchId });
      if (!matchExists) {
        throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
      }

      const controlled = req.body as ControlledBallInput;
      const hasOverrides = Object.keys(controlled).length > 0;
      const outcome = await generateNextBall(matchId, hasOverrides ? controlled : undefined);

      res.status(201).json({
        ball: outcome.ball,
        scoreboard: outcome.scoreboard,
        overCompleted: outcome.overCompleted,
        inningsChanged: outcome.inningsChanged,
        cycleRolledOver: outcome.cycleRolledOver,
      });
    } catch (err) {
      next(err);
    }
  },
);
