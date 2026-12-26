import { env } from '../../config/env.js';
import { BallModel } from '../../db/models/Ball.js';
import { CommentaryModel } from '../../db/models/Commentary.js';
import { logger } from '../../utils/logger.js';
import { type BallLike, serializeBall } from '../scoring.js';
import { wsHub } from '../wsHub.js';
import { generateWithAiDetailed } from './provider.js';

export interface GeneratedCommentary {
  text: string;
  source: 'ai' | 'fallback';
  provider: string;
  model: string;
}

const MAX_RETRIES = 2;
const BASE_RETRY_DELAY_MS = 250;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Deterministic one-line commentary grounded strictly in the delivery payload.
 * Used when GEMINI_API_KEY is unset or after retries are exhausted on transient failures.
 */
export function buildFallbackCommentary(ball: BallLike): string {
  const overLabel = `${ball.over - 1}.${ball.ball}`;

  if (ball.isWicket && ball.wicket) {
    const methodMap: Record<string, string> = {
      bowled: `clean bowled by ${ball.bowler}`,
      caught: ball.wicket.fielder
        ? `caught by ${ball.wicket.fielder} off ${ball.bowler}`
        : `caught and bowled by ${ball.bowler}`,
      lbw: `trapped lbw by ${ball.bowler}`,
      stumped: ball.wicket.fielder
        ? `stumped by ${ball.wicket.fielder} off ${ball.bowler}`
        : `stumped off ${ball.bowler}`,
      runout: ball.wicket.fielder ? `run out by ${ball.wicket.fielder}` : 'run out',
      hitwicket: `hit wicket off ${ball.bowler}`,
    };
    const how = methodMap[ball.wicket.type] || `dismissed off ${ball.bowler}`;
    return `${overLabel} WICKET! ${ball.wicket.playerOut} is ${how}.`;
  }

  if (ball.extraType === 'wide') {
    const runsWord = ball.extras === 1 ? '1 wide' : `${ball.extras} wides`;
    return `${overLabel} Wide ball from ${ball.bowler} to ${ball.batter}, ${runsWord} added.`;
  }

  if (ball.extraType === 'noball') {
    return ball.batterRuns > 0
      ? `${overLabel} No-ball from ${ball.bowler}! ${ball.batter} scores ${ball.batterRuns} off the bat (${ball.totalRuns} total).`
      : `${overLabel} No-ball from ${ball.bowler} to ${ball.batter}, ${ball.totalRuns} total run.`;
  }

  if (ball.extraType === 'bye') {
    return `${overLabel} ${ball.bowler} to ${ball.batter}, ${ball.extras} bye${ball.extras === 1 ? '' : 's'} taken.`;
  }

  if (ball.extraType === 'legbye') {
    return `${overLabel} ${ball.bowler} to ${ball.batter}, ${ball.extras} leg bye${ball.extras === 1 ? '' : 's'} taken.`;
  }

  if (ball.batterRuns === 6) {
    return `${overLabel} SIX! ${ball.batter} clears the ropes off ${ball.bowler}.`;
  }
  if (ball.batterRuns === 4) {
    return `${overLabel} FOUR! ${ball.batter} finds the boundary off ${ball.bowler}.`;
  }
  if (ball.batterRuns === 0) {
    return `${overLabel} Dot ball — ${ball.bowler} keeps ${ball.batter} quiet.`;
  }
  return `${overLabel} ${ball.batter} takes ${ball.batterRuns} run${ball.batterRuns === 1 ? '' : 's'} off ${ball.bowler}.`;
}

export async function generateBallCommentary(
  ball: BallLike,
  options?: { maxRetries?: number; retryDelayMs?: number },
): Promise<GeneratedCommentary> {
  const systemPrompt = [
    'You are a concise cricket ball-by-ball commentator.',
    'Generate EXACTLY ONE short sentence (max 22 words) describing ONLY the delivery provided.',
    'Use ONLY the factual fields provided. Never invent records, weather, historical stats, match totals, or player achievements.',
    'Do not use markdown or quotes.',
  ].join(' ');

  const factObject = {
    innings: ball.innings,
    over: ball.over,
    ball: ball.ball,
    batter: ball.batter,
    bowler: ball.bowler,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isLegal: ball.isLegal,
    isWicket: ball.isWicket,
    wicket: ball.wicket,
  };

  const maxRetries = options?.maxRetries ?? MAX_RETRIES;
  const baseDelay = options?.retryDelayMs ?? BASE_RETRY_DELAY_MS;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const result = await generateWithAiDetailed({
      systemPrompt,
      userPrompt: `Delivery data: ${JSON.stringify(factObject)}`,
      maxTokens: 60,
      temperature: 0.3,
      timeoutMs: Math.min(env.AI_TIMEOUT_MS, 5000),
    });

    if (result.response && result.response.text) {
      const singleLine = result.response.text
        .replace(/\s+/g, ' ')
        .replace(/^["']|["']$/g, '')
        .trim();
      return {
        text: singleLine.slice(0, 220),
        source: 'ai',
        provider: result.response.provider,
        model: result.response.model,
      };
    }

    if (!result.retryable || attempt === maxRetries) {
      break;
    }

    await sleep(baseDelay * Math.pow(2, attempt));
  }

  return {
    text: buildFallbackCommentary(ball),
    source: 'fallback',
    provider: 'deterministic',
    model: 'template-v1',
  };
}

function ballKey(matchId: string, seq: number): string {
  return `${matchId}:${seq}`;
}

/**
 * Reliable asynchronous commentary queue.
 * - Never silently discards pending deliveries.
 * - Deduplicates tasks by `(matchId, seq)`.
 * - Processes deliveries in ascending sequence order per match.
 * - Recovers persisted deliveries missing commentary after server restart.
 * - Never blocks the live scoreboard or WebSocket ball feed.
 */
class CommentaryQueue {
  private readonly queue: BallLike[] = [];
  private readonly pendingKeys = new Set<string>();
  private readonly activeKeys = new Set<string>();
  private activeCount = 0;
  private processedCount = 0;
  private droppedCount = 0;

  public enqueue(ball: BallLike): boolean {
    const key = ballKey(ball.matchId, ball.seq);
    if (this.pendingKeys.has(key) || this.activeKeys.has(key)) {
      return false; // Duplicate prevented
    }

    this.pendingKeys.add(key);

    // Insert keeping ascending seq order per queue scan
    const insertIdx = this.queue.findIndex(
      (item) => item.matchId === ball.matchId && item.seq > ball.seq,
    );
    if (insertIdx === -1) {
      this.queue.push(ball);
    } else {
      this.queue.splice(insertIdx, 0, ball);
    }

    this.drain();
    return true;
  }

  /**
   * Finds persisted balls without commentary and re-enqueues them in ascending order.
   */
  public async recoverPendingCommentary(limit = 200): Promise<number> {
    const missing = await BallModel.find({
      $or: [{ commentary: { $exists: false } }, { commentary: '' }, { commentary: null }],
    })
      .sort({ seq: 1 })
      .limit(limit)
      .lean();

    let enqueued = 0;
    for (const doc of missing) {
      if (this.enqueue(serializeBall(doc))) {
        enqueued += 1;
      }
    }

    if (enqueued > 0) {
      logger.info('Recovered pending commentary tasks', { enqueued });
    }
    return enqueued;
  }

  public async flushIdle(timeoutMs = 5000): Promise<void> {
    const start = Date.now();
    while (this.queue.length > 0 || this.activeCount > 0) {
      if (Date.now() - start > timeoutMs) {
        return;
      }
      await sleep(20);
    }
  }

  private drain(): void {
    while (this.activeCount < env.AI_COMMENTARY_CONCURRENCY && this.queue.length > 0) {
      const ball = this.queue.shift()!;
      const key = ballKey(ball.matchId, ball.seq);
      this.pendingKeys.delete(key);
      this.activeKeys.add(key);
      this.activeCount += 1;

      void this.process(ball).finally(() => {
        this.activeKeys.delete(key);
        this.activeCount -= 1;
        this.processedCount += 1;
        this.drain();
      });
    }
  }

  private async process(ball: BallLike): Promise<void> {
    try {
      // Idempotency check: skip regeneration if commentary already persisted
      const existing = await CommentaryModel.findOne({ matchId: ball.matchId, seq: ball.seq }).lean();
      if (existing) {
        await BallModel.updateOne(
          { matchId: ball.matchId, seq: ball.seq, $or: [{ commentary: '' }, { commentary: { $exists: false } }] },
          { $set: { commentary: existing.text, commentarySource: existing.source } },
        );
        return;
      }

      const generated = await generateBallCommentary(ball);

      await Promise.all([
        CommentaryModel.findOneAndUpdate(
          { matchId: ball.matchId, seq: ball.seq },
          {
            $setOnInsert: {
              matchId: ball.matchId,
              seq: ball.seq,
              innings: ball.innings,
              over: ball.over,
              ball: ball.ball,
              text: generated.text,
              source: generated.source,
              provider: generated.provider,
              model: generated.model,
            },
          },
          { upsert: true, new: true },
        ),
        BallModel.updateOne(
          { matchId: ball.matchId, seq: ball.seq },
          {
            $set: {
              commentary: generated.text,
              commentarySource: generated.source,
            },
          },
        ),
      ]);

      wsHub.broadcast(ball.matchId, {
        type: 'commentary',
        matchId: ball.matchId,
        seq: ball.seq,
        innings: ball.innings,
        over: ball.over,
        ball: ball.ball,
        text: generated.text,
        source: generated.source,
        provider: generated.provider,
        model: generated.model,
      });
    } catch (err) {
      logger.warn('Async commentary generation failed', {
        matchId: ball.matchId,
        seq: ball.seq,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  public getStats(): {
    queued: number;
    active: number;
    processed: number;
    dropped: number;
  } {
    return {
      queued: this.queue.length,
      active: this.activeCount,
      processed: this.processedCount,
      dropped: this.droppedCount,
    };
  }
}

export const commentaryQueue = new CommentaryQueue();
