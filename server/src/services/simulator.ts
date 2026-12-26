import { env } from '../config/env.js';
import { DEMO_MATCH_ID } from '../utils/cricketData.js';
import { logger } from '../utils/logger.js';
import { ensureDemoMatchExists, generateNextBall } from './ballEngine.js';

/**
 * Continuous, idempotent demo match simulator.
 * - Ensures matchId='demo' exists.
 * - Fires one realistic delivery every ~2.5s (configurable via DEMO_BALL_INTERVAL_MS).
 * - Prevents duplicate loops and never overlaps in-flight ticks.
 */
class DemoSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private tickInFlight = false;

  public async start(): Promise<void> {
    if (this.running) {
      logger.debug('Demo simulator already running; skipping duplicate start.');
      return;
    }

    await ensureDemoMatchExists();

    if (!env.DEMO_SIMULATOR_ENABLED) {
      logger.info('Demo simulator disabled by DEMO_SIMULATOR_ENABLED=false');
      return;
    }

    this.running = true;
    logger.info('Starting demo match simulator', {
      matchId: DEMO_MATCH_ID,
      intervalMs: env.DEMO_BALL_INTERVAL_MS,
    });

    this.scheduleNext(400); // Emit an initial delivery shortly after boot
  }

  public stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    logger.info('Demo match simulator stopped');
  }

  public isRunning(): boolean {
    return this.running;
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    this.timer = setTimeout(() => {
      void this.tick();
    }, delayMs);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    if (!this.running) return;
    if (this.tickInFlight) {
      this.scheduleNext(500);
      return;
    }

    this.tickInFlight = true;
    const startedAt = Date.now();
    try {
      await generateNextBall(DEMO_MATCH_ID);
    } catch (err) {
      logger.error('Demo simulator tick error', {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      this.tickInFlight = false;
      const elapsed = Date.now() - startedAt;
      const nextDelay = Math.max(250, env.DEMO_BALL_INTERVAL_MS - elapsed);
      this.scheduleNext(nextDelay);
    }
  }
}

export const demoSimulator = new DemoSimulator();
