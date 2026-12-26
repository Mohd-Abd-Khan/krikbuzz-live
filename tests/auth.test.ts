import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UserModel } from '../server/src/db/models/User.js';
import { createAdminUser, resetDatabase, startTestServer, type TestContext } from './helpers.js';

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

describe('Health and Authentication API', () => {
  it('returns exact { status: "ok" } from GET /api/health', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('signs up a fan user, hashes password, and ignores client-supplied role', async () => {
    const res = await request(ctx.app).post('/api/auth/signup').send({
      email: 'alice@example.com',
      password: 'Password123!',
      name: 'Alice Fan',
      role: 'admin', // Attempted privilege escalation MUST be ignored
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user.role).toBe('fan');
    expect(res.body.user.email).toBe('alice@example.com');
    expect(res.body.user.passwordHash).toBeUndefined();

    const stored = await UserModel.findOne({ email: 'alice@example.com' }).lean();
    expect(stored).not.toBeNull();
    expect(stored!.role).toBe('fan');
    expect(stored!.passwordHash).not.toBe('Password123!');
    expect(stored!.passwordHash.startsWith('$2')).toBe(true);
  });

  it('logs in with valid credentials and rejects invalid credentials', async () => {
    await request(ctx.app).post('/api/auth/signup').send({
      email: 'bob@example.com',
      password: 'CorrectPassword1!',
      name: 'Bob',
    });

    const okRes = await request(ctx.app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'CorrectPassword1!',
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.token).toBeTypeOf('string');
    expect(okRes.body.user.email).toBe('bob@example.com');

    const badRes = await request(ctx.app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'WrongPassword!',
    });
    expect(badRes.status).toBe(401);
  });

  it('blocks fans and unauthenticated callers from POST /api/matches/:id/simulate and allows admin', async () => {
    const unauth = await request(ctx.app).post('/api/matches/demo/simulate').send({});
    expect(unauth.status).toBe(401);

    const signup = await request(ctx.app).post('/api/auth/signup').send({
      email: 'fan@example.com',
      password: 'Password123!',
      name: 'Regular Fan',
    });
    const fanToken = signup.body.token as string;

    const fanRes = await request(ctx.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({});
    expect(fanRes.status).toBe(403);

    const admin = await createAdminUser();
    const adminLogin = await request(ctx.app).post('/api/auth/login').send({
      email: admin.email,
      password: admin.password,
    });
    const adminToken = adminLogin.body.token as string;

    const adminRes = await request(ctx.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ batterRuns: 4, extraType: 'none' });
    expect(adminRes.status).toBe(201);
    expect(adminRes.body.ball.seq).toBe(1);
    expect(adminRes.body.ball.batterRuns).toBe(4);
  });
});
