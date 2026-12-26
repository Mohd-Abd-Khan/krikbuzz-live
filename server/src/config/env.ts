import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.string().optional(),
  ALLOW_IN_MEMORY_DB: z
    .string()
    .optional()
    .transform((val) => val === 'true' || val === '1'),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default('7d'),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  ADMIN_NAME: z.string().min(1).default('Match Admin'),
  DEMO_SIMULATOR_ENABLED: z
    .string()
    .optional()
    .transform((val) => val !== 'false' && val !== '0'),
  DEMO_BALL_INTERVAL_MS: z.coerce.number().int().min(200).max(60000).default(2500),
  AI_PROVIDER: z.enum(['gemini', 'groq', 'openrouter', 'auto', 'none']).default('auto'),
  AI_MODEL: z.string().optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(8000),
  AI_COMMENTARY_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
  GEMINI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  REDIS_URL: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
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
  if (!raw.MONGODB_URI && !raw.ALLOW_IN_MEMORY_DB) {
    throw new Error('MONGODB_URI is required in production.');
  }
}

export const env = {
  ...raw,
  JWT_SECRET:
    raw.JWT_SECRET && raw.JWT_SECRET.length >= 16
      ? raw.JWT_SECRET
      : 'dev-only-krikbuzz-secret-change-in-production-32chars',
  CORS_ORIGINS: raw.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};

export type AppEnv = typeof env;
