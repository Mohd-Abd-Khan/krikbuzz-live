import { WebSocket } from 'ws';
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

function openWs(url: string): Promise<{ ws: WebSocket; balls: number[]; messages: Array<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const balls: number[] = [];
    const messages: Array<Record<string, unknown>> = [];

    ws.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
      messages.push(parsed);
      if (parsed.type === 'ball' && typeof parsed.seq === 'number') {
        balls.push(parsed.seq);
      }
    });

    ws.once('open', () => resolve({ ws, balls, messages }));
    ws.once('error', reject);
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for WebSocket condition');
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('WebSocket Broadcast & Race-Safe Reconnection Replay', () => {
  it('replays missed balls strictly in order with zero gaps and zero duplicates, then transitions to live', async () => {
    // Persist initial 5 deliveries before client reconnects
    for (let i = 0; i < 5; i++) {
      await generateNextBall('demo', { batterRuns: 1 });
    }

    // Reconnect from seq=2 (should replay 3, 4, 5 only)
    const client = await openWs(`${ctx.wsUrl}?matchId=demo&since=2`);
    try {
      await waitFor(() => client.balls.length >= 3);
      expect(client.balls).toEqual([3, 4, 5]);

      // Emit 3 live deliveries after reconnect
      await generateNextBall('demo', { batterRuns: 4 });
      await generateNextBall('demo', { batterRuns: 0, extraType: 'wide', extras: 1 });
      await generateNextBall('demo', { batterRuns: 6 });

      await waitFor(() => client.balls.length >= 6);
      expect(client.balls).toEqual([3, 4, 5, 6, 7, 8]);
      // Ensure zero duplicates
      expect(new Set(client.balls).size).toBe(6);
    } finally {
      client.ws.close();
    }
  });

  it('buffers live events arriving during replay without losing or duplicating balls', async () => {
    // Seed 10 balls
    for (let i = 0; i < 10; i++) {
      await generateNextBall('demo', { batterRuns: i % 4 });
    }

    // Connect AND immediately fire live balls concurrently while replay query runs
    const clientPromise = openWs(`${ctx.wsUrl}?matchId=demo&since=0`);
    const client = await clientPromise;
    try {
      await Promise.all([
        generateNextBall('demo', { batterRuns: 1 }),
        generateNextBall('demo', { batterRuns: 2 }),
        generateNextBall('demo', { batterRuns: 4 }),
      ]);

      await waitFor(() => client.balls.length >= 13);
      expect(client.balls).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      expect(new Set(client.balls).size).toBe(13);
    } finally {
      client.ws.close();
    }
  });
});
