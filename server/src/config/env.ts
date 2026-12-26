import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve `.env` deterministically from the repository root (`15_krickBuzz/.env`),
// whether running from compiled output (`dist-server/config`) or TS source (`server/src/config`).
const envCandidates = [
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../../../.env'),
  path.resolve(process.cwd(), '.env'),
];
export const ENV_FILE_PATH = envCandidates.find((p) => fs.existsSync(p)) ?? envCandidates[0];
dotenv.config({ path: ENV_FILE_PATH });

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.preprocess(emptyToUndefined, z.string().trim().optional()),
  ALLOW_IN_MEMORY_DB: z
    .string()
    .optional()
    .transform((val) => val === 'true' || val === '1'),
  JWT_SECRET: z.preprocess(emptyToUndefined, z.string().optional()),
  JWT_EXPIRES_IN: z.string().default('7d'),
  ADMIN_NAME: z.string().trim().min(1).default('Match Admin'),
  ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.string().trim().email().optional()),
  ADMIN_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
  DEMO_SIMULATOR_ENABLED: z
    .string()
    .optional()
    .transform((val) => val !== 'false' && val !== '0'),
  DEMO_BALL_INTERVAL_MS: z.coerce.number().int().min(200).max(60000).default(2500),
  GROQ_API_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
  GROQ_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1).default('openai/gpt-oss-120b'),
  ),
  AI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(8000),
  AI_COMMENTARY_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
  AI_MAX_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(8),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment validation failed');
}

const raw = parsed.data;

if (raw.NODE_ENV === 'production') {
  if (!raw.JWT_SECRET || raw.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 characters in production.');
  }
  if (!raw.MONGODB_URI) {
    throw new Error(
      'MONGODB_URI is required in production. In-memory database fallback is forbidden in production.',
    );
  }
}

if ((raw.ADMIN_EMAIL && !raw.ADMIN_PASSWORD) || (!raw.ADMIN_EMAIL && raw.ADMIN_PASSWORD)) {
  console.warn(
    'Warning: Both ADMIN_EMAIL and ADMIN_PASSWORD must be set together to bootstrap the admin account.',
  );
}

export const env = {
  ...raw,
  // Never permit in-memory fallback in production even if the flag is accidentally set
  ALLOW_IN_MEMORY_DB: raw.NODE_ENV === 'production' ? false : raw.ALLOW_IN_MEMORY_DB,
  JWT_SECRET:
    raw.JWT_SECRET && raw.JWT_SECRET.length >= 16
      ? raw.JWT_SECRET
      : 'dev-only-krikbuzz-secret-change-in-production-32chars',
  CORS_ORIGINS: raw.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};

export type AppEnv = typeof env;
