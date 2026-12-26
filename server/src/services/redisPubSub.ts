import { Redis } from 'ioredis';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

export type MatchEventHandler = (matchId: string, payload: Record<string, unknown>) => void;

const CHANNEL = 'krikbuzz:match-events';

interface PubSubEnvelope {
  originId: string;
  matchId: string;
  payload: Record<string, unknown>;
}

/**
 * Optional Redis Pub/Sub bridge for horizontal multi-instance WebSocket scaling.
 * When REDIS_URL is not configured, the server operates in single-instance mode cleanly.
 */
class RedisPubSubBridge {
  private readonly originId = crypto.randomUUID();
  private publisher: Redis | null = null;
  private subscriber: Redis | null = null;
  private enabled = false;
  private onRemoteEvent: MatchEventHandler | null = null;

  public async initialize(handler: MatchEventHandler): Promise<void> {
    this.onRemoteEvent = handler;

    if (!env.REDIS_URL) {
      logger.info('Redis Pub/Sub disabled (REDIS_URL not configured); using single-instance hub.');
      return;
    }

    try {
      this.publisher = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: true });
      this.subscriber = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: true });

      await Promise.all([this.publisher.connect(), this.subscriber.connect()]);
      await this.subscriber.subscribe(CHANNEL);

      this.subscriber.on('message', (channel: string, raw: string) => {
        if (channel !== CHANNEL || !this.onRemoteEvent) return;
        try {
          const parsed = JSON.parse(raw) as PubSubEnvelope;
          if (parsed.originId === this.originId) return; // Already delivered locally
          this.onRemoteEvent(parsed.matchId, parsed.payload);
        } catch (err) {
          logger.warn('Failed to parse Redis pub/sub event', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });

      this.enabled = true;
      logger.info('Redis Pub/Sub bridge connected for multi-instance WebSocket fan-out');
    } catch (err) {
      logger.warn('Redis Pub/Sub unavailable; continuing in single-instance mode', {
        error: err instanceof Error ? err.message : String(err),
      });
      await this.close();
    }
  }

  public publish(matchId: string, payload: Record<string, unknown>): void {
    if (!this.enabled || !this.publisher) return;
    const envelope: PubSubEnvelope = {
      originId: this.originId,
      matchId,
      payload,
    };
    this.publisher.publish(CHANNEL, JSON.stringify(envelope)).catch((err: unknown) => {
      logger.warn('Redis publish failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  public async close(): Promise<void> {
    this.enabled = false;
    await Promise.allSettled([
      this.publisher?.quit(),
      this.subscriber?.quit(),
    ]);
    this.publisher = null;
    this.subscriber = null;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }
}

export const redisPubSub = new RedisPubSubBridge();
