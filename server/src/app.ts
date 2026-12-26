import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { askRouter } from './routes/ask.js';
import { authRouter } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { healthRouter } from './routes/health.js';
import { matchesRouter } from './routes/matches.js';
import { predictionsRouter } from './routes/predictions.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(): express.Express {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false, // Allow Vite-built inline assets & WS connections cleanly
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use((req, res, next) => {
    const requestOrigin = req.headers.origin;
    const host = req.headers.host;
    const sameOrigin =
      Boolean(requestOrigin) &&
      Boolean(host) &&
      (requestOrigin === `https://${host}` || requestOrigin === `http://${host}`);

    cors({
      origin: (origin, callback) => {
        if (!origin || sameOrigin) {
          callback(null, true);
          return;
        }
        if (
          env.NODE_ENV !== 'production' ||
          env.CORS_ORIGINS.includes('*') ||
          env.CORS_ORIGINS.includes(origin)
        ) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })(req, res, next);
  });

  app.use(express.json({ limit: '100kb' }));

  // Mandatory API routes
  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchesRouter);
  app.use('/api/matches/:id', predictionsRouter);
  app.use('/api/matches/:id', chatRouter);
  app.use('/api/matches/:id', askRouter);

  // Unknown API route returns clean JSON 404
  app.use('/api/*', notFoundHandler);

  // Serve built React frontend in production (single persistent service)
  const candidates = [
    path.resolve(__dirname, '../dist'),
    path.resolve(__dirname, '../../dist'),
  ];
  const distDir = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
  if (distDir) {
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.use(notFoundHandler);
  }

  app.use(errorHandler);
  return app;
}
