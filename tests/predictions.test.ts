import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

async function signupUser(name: string, email: string): Promise<string> {
  const res = await request(ctx.app).post('/api/auth/signup').send({
    name,
    email,
    password: 'Password123!',
  });
  return res.body.token as string;
}

describe('Over Predictions & Live Leaderboard', () => {
  it('validates buckets, rejects duplicates, locks once over starts, and scores 10/3/0 accurately', async () => {
    const t1 = await signupUser('Exact Fan', 'exact@example.com');
    const t2 = await signupUser('Adjacent Fan', 'adj@example.com');
    const t3 = await signupUser('Wrong Fan', 'wrong@example.com');

    // Invalid bucket rejected
    const invalid = await request(ctx.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${t1}`)
      .send({ innings: 1, over: 1, bucket: '100+' });
    expect(invalid.status).toBe(400);

    // Arbitrary future over rejected (must predict exact next upcoming over 1)
    const futureOver = await request(ctx.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${t1}`)
      .send({ innings: 1, over: 5, bucket: '6-10' });
    expect(futureOver.status).toBe(409);
    expect(futureOver.body.code).toBe('INVALID_TARGET_OVER');

    // Future innings rejected
    const futureInnings = await request(ctx.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${t1}`)
      .send({ innings: 2, over: 1, bucket: '6-10' });
    expect(futureInnings.status).toBe(409);
    expect(futureInnings.body.code).toBe('INVALID_INNINGS');

    // Valid predictions before over 1 begins
    const p1 = await request(ctx.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${t1}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    expect(p1.status).toBe(201);

    const p2 = await request(ctx.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${t2}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(p2.status).toBe(201);

    const p3 = await request(ctx.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${t3}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(p3.status).toBe(201);

    // Duplicate prediction rejected
    const dup = await request(ctx.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${t1}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(dup.status).toBe(409);

    // Play first ball of over 1 -> over 1 is now locked!
    await generateNextBall('demo', { batterRuns: 2 });

    const lateUser = await signupUser('Late Fan', 'late@example.com');
    const late = await request(ctx.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${lateUser}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(late.status).toBe(409);

    // Complete over 1 with total 12 runs (bucket '11+'): 2 + 2 + 2 + 2 + 2 + 2 = 12
    for (let i = 0; i < 5; i++) {
      await generateNextBall('demo', { batterRuns: 2 });
    }

    // Allow async scoring promise to flush
    await new Promise((r) => setTimeout(r, 150));

    const lbRes = await request(ctx.app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    const lb = lbRes.body.leaderboard as Array<{
      rank: number;
      userName: string;
      totalPoints: number;
      correctPredictions: number;
    }>;
    expect(lb).toHaveLength(3);
    expect(lb[0]).toMatchObject({ rank: 1, userName: 'Exact Fan', totalPoints: 10, correctPredictions: 1 });
    expect(lb[1]).toMatchObject({ rank: 2, userName: 'Adjacent Fan', totalPoints: 3, correctPredictions: 0 });
    expect(lb[2]).toMatchObject({ rank: 3, userName: 'Wrong Fan', totalPoints: 0, correctPredictions: 0 });
  });
});
