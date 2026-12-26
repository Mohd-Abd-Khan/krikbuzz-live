import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

let memoryServer: { getUri: () => string; stop: () => Promise<boolean> } | null = null;

export async function connectDatabase(overrideUri?: string): Promise<string> {
  if (mongoose.connection.readyState === 1) {
    return overrideUri || env.MONGODB_URI || 'connected';
  }

  let uri = overrideUri || env.MONGODB_URI;

  if (!uri && (env.ALLOW_IN_MEMORY_DB || env.NODE_ENV === 'test')) {
    logger.warn('MONGODB_URI not set; starting mongodb-memory-server for local/test usage.');
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const server = await MongoMemoryServer.create();
    memoryServer = server;
    uri = server.getUri();
  }

  if (!uri) {
    throw new Error(
      'MONGODB_URI is not configured. Set MONGODB_URI in .env (or ALLOW_IN_MEMORY_DB=true for local development).',
    );
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10000,
  });

  logger.info('MongoDB connected', {
    dbName: mongoose.connection.name,
    inMemory: Boolean(memoryServer),
  });

  return uri;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

export function isUsingInMemoryDb(): boolean {
  return Boolean(memoryServer);
}
