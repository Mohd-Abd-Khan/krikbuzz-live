import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateNextBall } from '../server/src/services/ballEngine.js';
import { calculateRunRate, formatOvers } from '../server/src/services/scoring.js';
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

describe('Live Score Engine & Ball History Contract', () => {
  it('formats cricket overs correctly and calculates run rate from legal balls only', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(3)).toBe('0.3');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(63)).toBe('10.3');
    expect(calculateRunRate(12, 6)).toBe(12);
    expect(calculateRunRate(9, 3)).toBe(18);
  });

  it('persists every delivery including wides and no-balls with increasing seq and accurate score', async () => {
    await generateNextBall('demo', { batterRuns: 4, extraType: 'none' }); // seq 1, legal 1
    await generateNextBall('demo', { batterRuns: 0, extraType: 'wide', extras: 1 }); // seq 2, illegal
    await generateNextBall('demo', { batterRuns: 2, extraType: 'noball', extras: 1 }); // seq 3, illegal (3 total)
    await generateNextBall('demo', { batterRuns: 0, extraType: 'none', isWicket: true, wicketType: 'bowled' }); // seq 4, legal 2
    await generateNextBall('demo', { batterRuns: 6, extraType: 'none' }); // seq 5, legal 3

    const res = await request(ctx.app).get('/api/matches/demo/balls?since=0');
    expect(res.status).toBe(200);
    expect(res.body.balls).toHaveLength(5);
    expect(res.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(res.body.balls[1].isLegal).toBe(false);
    expect(res.body.balls[2].isLegal).toBe(false);

    // Since filter returns strictly greater than seq
    const sinceRes = await request(ctx.app).get('/api/matches/demo/balls?since=2');
    expect(sinceRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([3, 4, 5]);

    const matchRes = await request(ctx.app).get('/api/matches/demo');
    const sb = matchRes.body.scoreboard.active;
    // Total runs = 4 + 1(wd) + (2+1 nb) + 0(W) + 6 = 14
    expect(sb.totalRuns).toBe(14);
    expect(sb.wickets).toBe(1);
    expect(sb.legalBalls).toBe(3);
    expect(sb.totalDeliveries).toBe(5);
    expect(sb.overs).toBe('0.3');
    // Run rate uses 3 legal balls (14 * 6 / 3 = 28.00), NOT 5 delivery records
    expect(sb.runRate).toBe(28);
    expect(sb.extras.wides).toBe(1);
    expect(sb.extras.noBalls).toBe(1);
  });

  it('always includes the demo match in GET /api/matches', async () => {
    const res = await request(ctx.app).get('/api/matches');
    expect(res.status).toBe(200);
    const demo = res.body.matches.find((m: { matchId: string }) => m.matchId === 'demo');
    expect(demo).toBeDefined();
    expect(demo.status).toBe('live');
  });
});
