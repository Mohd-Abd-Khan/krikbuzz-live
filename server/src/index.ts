import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase, isUsingInMemoryDb } from './db/connection.js';
import { bootstrapAdminAccount } from './services/adminBootstrap.js';
import { commentaryQueue } from './services/ai/commentary.js';
import { resolveAiProvider } from './services/ai/provider.js';
import { ensureDemoMatchExists } from './services/ballEngine.js';
import { demoSimulator } from './services/simulator.js';
import { wsHub } from './services/wsHub.js';
import { logger } from './utils/logger.js';

async function bootstrap(): Promise<void> {
  await connectDatabase();
  await bootstrapAdminAccount();
  await ensureDemoMatchExists();

  const app = createApp();
  const server = http.createServer(app);

  wsHub.attach(server);

  await new Promise<void>((resolve) => {
    server.listen(env.PORT, '0.0.0.0', () => resolve());
  });

  const ai = resolveAiProvider();
  logger.info('Krikbuzz Live server started', {
    port: env.PORT,
    host: '0.0.0.0',
    nodeEnv: env.NODE_ENV,
    dbMode: isUsingInMemoryDb() ? 'in-memory (dev/test only)' : 'mongodb',
    aiMode: ai.provider === 'gemini' ? `gemini (${ai.model})` : 'deterministic fallback (GEMINI_API_KEY unset)',
    wsPath: '/ws',
  });

  await demoSimulator.start();
  void commentaryQueue.recoverPendingCommentary();

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}; shutting down gracefully...`);
    demoSimulator.stop();
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Fatal startup error', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
