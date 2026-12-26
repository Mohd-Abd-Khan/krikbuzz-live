import { env } from '../../config/env.js';
import { BallModel } from '../../db/models/Ball.js';
import { CommentaryModel } from '../../db/models/Commentary.js';
import { logger } from '../../utils/logger.js';
import type { BallLike } from '../scoring.js';
import { wsHub } from '../wsHub.js';
import { generateWithAi } from './provider.js';

export interface GeneratedCommentary {
  text: string;
  source: 'ai' | 'fallback';
  provider: string;
  model: string;
}

/**
 * Deterministic one-line commentary grounded strictly in the delivery payload.
 * Used when no LLM API key is configured or if the provider times out.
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
      runout: ball.wicket.fielder
        ? `run out by ${ball.wicket.fielder}`
        : `run out`,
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

export async function generateBallCommentary(ball: BallLike): Promise<GeneratedCommentary> {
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

  const aiResult = await generateWithAi({
    systemPrompt,
    userPrompt: `Delivery data: ${JSON.stringify(factObject)}`,
    maxTokens: 60,
    temperature: 0.3,
    timeoutMs: Math.min(env.AI_TIMEOUT_MS, 5000),
  });

  if (aiResult && aiResult.text) {
    // Enforce single line and remove stray quotes
    const singleLine = aiResult.text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    return {
      text: singleLine.slice(0, 220),
      source: 'ai',
      provider: aiResult.provider,
      model: aiResult.model,
    };
  }

  return {
    text: buildFallbackCommentary(ball),
    source: 'fallback',
    provider: 'deterministic',
    model: 'template-v1',
  };
}

/**
 * Bounded-concurrency asynchronous commentary queue.
 * Guarantees AI commentary latency or failure NEVER blocks the live ball feed or simulator.
 */
class CommentaryQueue {
  private readonly queue: BallLike[] = [];
  private activeCount = 0;
  private readonly maxQueueSize = 200;

  public enqueue(ball: BallLike): void {
    if (this.queue.length >= this.maxQueueSize) {
      // Drop oldest pending item under extreme backlog so memory remains bounded
      this.queue.shift();
    }
    this.queue.push(ball);
    this.drain();
  }

  private drain(): void {
    while (this.activeCount < env.AI_COMMENTARY_CONCURRENCY && this.queue.length > 0) {
      const ball = this.queue.shift()!;
      this.activeCount += 1;
      void this.process(ball).finally(() => {
        this.activeCount -= 1;
        this.drain();
      });
    }
  }

  private async process(ball: BallLike): Promise<void> {
    try {
      const generated = await generateBallCommentary(ball);

      await Promise.all([
        CommentaryModel.findOneAndUpdate(
          { matchId: ball.matchId, seq: ball.seq },
          {
            $set: {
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

  public getStats(): { queued: number; active: number } {
    return { queued: this.queue.length, active: this.activeCount };
  }
}

export const commentaryQueue = new CommentaryQueue();
