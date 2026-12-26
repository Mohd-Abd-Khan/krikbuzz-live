import http from 'node:http';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../server/src/app.js';
import { BallModel } from '../server/src/db/models/Ball.js';
import { ChatMessageModel } from '../server/src/db/models/ChatMessage.js';
import { CommentaryModel } from '../server/src/db/models/Commentary.js';
import { CounterModel } from '../server/src/db/models/Counter.js';
import { InningsSummaryModel } from '../server/src/db/models/InningsSummary.js';
import { MatchModel } from '../server/src/db/models/Match.js';
import { PredictionModel } from '../server/src/db/models/Prediction.js';
import { UserModel } from '../server/src/db/models/User.js';
import { chatLimiter } from '../server/src/middleware/rateLimit.js';
import { ensureDemoMatchExists } from '../server/src/services/ballEngine.js';
import { wsHub } from '../server/src/services/wsHub.js';

export interface TestContext {
  app: ReturnType<typeof createApp>;
  server: http.Server;
  baseUrl: string;
  wsUrl: string;
  stop: () => Promise<void>;
}

let mongo: MongoMemoryServer | null = null;

export async function startTestServer(): Promise<TestContext> {
  process.env.NODE_ENV = 'test';
  process.env.DEMO_SIMULATOR_ENABLED = 'false';
  // Explicitly blank so unit tests never make live network calls to Gemini from local .env
  process.env.GEMINI_API_KEY = '';

  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind test server port');
  }

  const baseUrl = `http://127.0.0.1:${address.port}`;
  const wsUrl = `ws://127.0.0.1:${address.port}/ws`;

  return {
    app,
    server,
    baseUrl,
    wsUrl,
    stop: async () => {
      await wsHub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await mongoose.disconnect();
      if (mongo) {
        await mongo.stop();
        mongo = null;
      }
    },
  };
}

export async function resetDatabase(): Promise<void> {
  chatLimiter.reset();
  await Promise.all([
    UserModel.deleteMany({}),
    MatchModel.deleteMany({}),
    BallModel.deleteMany({}),
    CounterModel.deleteMany({}),
    PredictionModel.deleteMany({}),
    ChatMessageModel.deleteMany({}),
    CommentaryModel.deleteMany({}),
    InningsSummaryModel.deleteMany({}),
  ]);
  await ensureDemoMatchExists();
}

export async function createAdminUser(
  email = 'admin@krikbuzz.test',
  password = 'AdminPassword123!',
): Promise<{ email: string; password: string; id: string }> {
  const hash = await bcrypt.hash(password, 10);
  const doc = await UserModel.create({
    email,
    passwordHash: hash,
    name: 'Test Admin',
    role: 'admin',
  });
  return { email, password, id: doc._id.toString() };
}
