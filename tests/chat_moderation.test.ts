import request from 'supertest';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

describe('Fan Chat, Rate Limit & Moderation', () => {
  it('persists and broadcasts valid chat messages, blocks abuse with 422, and rate-limits >5/10s with 429', async () => {
    const signup = await request(ctx.app).post('/api/auth/signup').send({
      name: 'Chatty Fan',
      email: 'chatty@example.com',
      password: 'Password123!',
    });
    const token = signup.body.token as string;

    const ws = new WebSocket(`${ctx.wsUrl}?matchId=demo&since=0`);
    const receivedChat: string[] = [];
    ws.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString()) as { type: string; text?: string };
      if (parsed.type === 'chat' && parsed.text) receivedChat.push(parsed.text);
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    try {
      // Abusive message MUST return 422
      const blocked = await request(ctx.app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'You are a fucking idiot, fuck you!' });
      expect(blocked.status).toBe(422);

      // Subtle self-harm encouragement MUST also be blocked by deterministic fallback
      const selfHarm = await request(ctx.app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Go throw yourself off a bridge you pathetic loser' });
      expect(selfHarm.status).toBe(422);

      // Send 3 more valid messages (total 5 counted within 10s window — blocked msgs also hit rate limiter)
      for (let i = 1; i <= 3; i++) {
        const res = await request(ctx.app)
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${token}`)
          .send({ text: `Great shot #${i}!` });
        expect(res.status).toBe(201);
      }

      // 6th request within 10 seconds MUST return 429
      const limited = await request(ctx.app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'Too fast!' });
      expect(limited.status).toBe(429);

      // Verify history persisted only accepted messages
      const history = await request(ctx.app).get('/api/matches/demo/chat');
      expect(history.status).toBe(200);
      expect(history.body.messages).toHaveLength(3);

      await new Promise((r) => setTimeout(r, 150));
      expect(receivedChat).toContain('Great shot #1!');
      expect(receivedChat).toHaveLength(3);
    } finally {
      ws.close();
    }
  });
});
