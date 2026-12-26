import request from 'supertest';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { InningsSummaryModel } from '../server/src/db/models/InningsSummary.js';
import { generateAndPersistInningsSummary } from '../server/src/services/ai/inningsSummary.js';
import { generateNextBall } from '../server/src/services/ballEngine.js';
import { resetDatabase, startTestServer, type TestContext } from './helpers.js';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await startTestServer();
});

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await ctx.stop();
});

describe('Innings Transition Synchronization & 3-Highlight Summary (G2)', () => {
  it('transitions cleanly to innings 2, emits one innings_change event, and persists exactly 3 highlights', async () => {
    const events: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`${ctx.wsUrl}?matchId=demo&since=0`);
    ws.on('message', (raw) => {
      events.push(JSON.parse(raw.toString()) as Record<string, unknown>);
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    try {
      // Score some runs then take 10 wickets to finish innings 1
      await generateNextBall('demo', { batterRuns: 4 });
      await generateNextBall('demo', { batterRuns: 6 });
      for (let i = 0; i < 10; i++) {
        await generateNextBall('demo', { isWicket: true, wicketType: 'bowled' });
      }

      // Allow async summary persistence & WS delivery
      await new Promise((r) => setTimeout(r, 400));

      const matchRes = await request(ctx.app).get('/api/matches/demo');
      expect(matchRes.status).toBe(200);
      expect(matchRes.body.match.currentInnings).toBe(2);
      expect(matchRes.body.scoreboard.currentInnings).toBe(2);
      expect(matchRes.body.scoreboard.target).toBe(11);
      expect(matchRes.body.match.battingTeam).toBe('Bengaluru Titans');
      expect(matchRes.body.match.bowlingTeam).toBe('Mumbai Mavericks');

      // Exactly ONE innings_change event emitted for the transition
      const transitions = events.filter((e) => e.type === 'innings_change');
      expect(transitions).toHaveLength(1);
      expect(transitions[0].innings).toBe(2);
      expect(transitions[0].battingTeam).toBe('Bengaluru Titans');
      expect(transitions[0].target).toBe(11);

      // Summary persisted with EXACTLY 3 highlights
      const sumRes = await request(ctx.app).get('/api/matches/demo/summary');
      expect(sumRes.status).toBe(200);
      expect(sumRes.body.highlights).toHaveLength(3);
      expect(sumRes.body.status).toBe('completed');
      expect(sumRes.body.source).toBe('fallback');

      // Calling summary generation again does NOT create a duplicate document
      await generateAndPersistInningsSummary({
        matchId: 'demo',
        cycle: 1,
        innings: 1,
        battingTeam: 'Mumbai Mavericks',
        bowlingTeam: 'Bengaluru Titans',
        oversPerInnings: 20,
      });
      const count = await InningsSummaryModel.countDocuments({
        matchId: 'demo',
        cycle: 1,
        innings: 1,
      });
      expect(count).toBe(1);
    } finally {
      ws.close();
    }
  });
});
