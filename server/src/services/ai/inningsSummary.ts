import { BallModel } from '../../db/models/Ball.js';
import {
  type IInningsSummary,
  InningsSummaryModel,
} from '../../db/models/InningsSummary.js';
import { logger } from '../../utils/logger.js';
import { computeInningsScoreboard, serializeBall } from '../scoring.js';
import { wsHub } from '../wsHub.js';
import { generateWithAi } from './provider.js';

function buildFallbackHighlights(params: {
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  topBatter: { name: string; runs: number; balls: number; fours: number; sixes: number } | undefined;
  topBowler: { name: string; wickets: number; runsConceded: number; overs: string } | undefined;
}): [string, string, string] {
  const h1 = `${params.battingTeam} finished on ${params.runs}/${params.wickets} in ${params.overs} overs (RR ${params.runRate}).`;
  const h2 = params.topBatter
    ? `Top scorer: ${params.topBatter.name} with ${params.topBatter.runs} off ${params.topBatter.balls} balls (${params.topBatter.fours}x4, ${params.topBatter.sixes}x6).`
    : `${params.battingTeam} completed their innings without recorded batter totals.`;
  const h3 = params.topBowler
    ? params.topBowler.wickets > 0
      ? `Leading bowler: ${params.topBowler.name} took ${params.topBowler.wickets}/${params.topBowler.runsConceded} in ${params.topBowler.overs} overs.`
      : `${params.topBowler.name} was the tightest option for ${params.bowlingTeam} (${params.topBowler.runsConceded} runs in ${params.topBowler.overs} overs).`
    : `${params.bowlingTeam} completed bowling duties.`;
  return [h1, h2, h3];
}

/**
 * Generates and persists an innings summary containing EXACTLY 3 grounded highlights.
 * Idempotent per (matchId, cycle, innings) to guarantee duplicate summaries never occur.
 */
export async function generateAndPersistInningsSummary(params: {
  matchId: string;
  cycle: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  oversPerInnings: number;
}): Promise<IInningsSummary | null> {
  // Duplicate check
  const existing = await InningsSummaryModel.findOne({
    matchId: params.matchId,
    cycle: params.cycle,
    innings: params.innings,
  }).lean();
  if (existing) {
    return existing;
  }

  const balls = await BallModel.find({
    matchId: params.matchId,
    cycle: params.cycle,
    innings: params.innings,
  })
    .sort({ seq: 1 })
    .lean();

  if (balls.length === 0) {
    return null;
  }

  const sb = computeInningsScoreboard(
    params.innings,
    balls.map(serializeBall),
    params.oversPerInnings,
  );
  const topBatter = [...sb.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowler = [...sb.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded,
  )[0];

  const fallback = buildFallbackHighlights({
    battingTeam: params.battingTeam,
    bowlingTeam: params.bowlingTeam,
    runs: sb.totalRuns,
    wickets: sb.wickets,
    overs: sb.overs,
    runRate: sb.runRate,
    topBatter,
    topBowler,
  });

  let highlights: string[] = [...fallback];
  let source: 'ai' | 'fallback' = 'fallback';
  let provider = 'deterministic';
  let modelName = 'summary-template-v1';

  const evidence = {
    innings: params.innings,
    battingTeam: params.battingTeam,
    bowlingTeam: params.bowlingTeam,
    totalRuns: sb.totalRuns,
    wickets: sb.wickets,
    overs: sb.overs,
    runRate: sb.runRate,
    extras: sb.extras.total,
    topBatter,
    topBowler,
  };

  const aiResult = await generateWithAi({
    systemPrompt: [
      'Generate EXACTLY 3 concise cricket innings highlights grounded ONLY in the JSON evidence provided.',
      'Do not invent players, numbers, records, or events.',
      'Respond ONLY with a valid JSON array of exactly 3 strings.',
    ].join(' '),
    userPrompt: JSON.stringify(evidence),
    maxTokens: 300,
    temperature: 0.2,
  });

  if (aiResult?.text) {
    try {
      const matchArr = aiResult.text.match(/\[[\s\S]*\]/);
      if (matchArr) {
        const parsed = JSON.parse(matchArr[0]) as unknown;
        if (
          Array.isArray(parsed) &&
          parsed.length === 3 &&
          parsed.every((item) => typeof item === 'string' && item.trim().length > 0)
        ) {
          highlights = parsed.map((s) => s.trim().slice(0, 240));
          source = 'ai';
          provider = aiResult.provider;
          modelName = aiResult.model;
        }
      }
    } catch {
      // Keep deterministic fallback
    }
  }

  const saved = await InningsSummaryModel.findOneAndUpdate(
    {
      matchId: params.matchId,
      cycle: params.cycle,
      innings: params.innings,
    },
    {
      $setOnInsert: {
        matchId: params.matchId,
        cycle: params.cycle,
        innings: params.innings,
        battingTeam: params.battingTeam,
        bowlingTeam: params.bowlingTeam,
        totalRuns: sb.totalRuns,
        wickets: sb.wickets,
        overs: sb.overs,
        runRate: sb.runRate,
        highlights,
        source,
        provider,
        modelName,
      },
    },
    { upsert: true, returnDocument: 'after' },
  ).lean();

  logger.info('Persisted innings summary', {
    matchId: params.matchId,
    cycle: params.cycle,
    innings: params.innings,
    source: saved.source,
  });

  wsHub.broadcast(params.matchId, {
    type: 'innings_summary',
    matchId: params.matchId,
    cycle: saved.cycle,
    innings: saved.innings,
    battingTeam: saved.battingTeam,
    bowlingTeam: saved.bowlingTeam,
    totalRuns: saved.totalRuns,
    wickets: saved.wickets,
    overs: saved.overs,
    runRate: saved.runRate,
    highlights: saved.highlights,
    source: saved.source,
    provider: saved.provider,
  });

  return saved;
}
