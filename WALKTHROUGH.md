# Krikbuzz Live — Code Walkthrough Guide

Use this concise guide to understand and explain the most important code paths during a technical review or walkthrough.

## 1. Startup & Lifecycle
- **`server/src/index.ts` → `bootstrap()`**: Connects to MongoDB, provisions the admin account from environment variables, ensures match `demo` exists, creates the Express HTTP server, attaches the native WebSocket hub on `/ws`, listens on `0.0.0.0:$PORT`, logs DB & Groq/fallback mode explicitly, and launches the continuous demo simulator. Handles `SIGINT`/`SIGTERM` cleanly.
- **`server/src/app.ts` → `createApp()`**: Builds the Express app separately from `index.ts` so Supertest integration tests can mount the exact same routes and middleware without starting background timers. In production it serves the built Vite SPA from `dist/` (checking `../dist` when compiled into `dist-server/`).
- **`server/src/config/env.ts`**: Zod-validates all environment variables. In `NODE_ENV=production`, strictly requires `MONGODB_URI` (refusing in-memory DB fallback) and `JWT_SECRET` (≥32 characters).

## 2. Persistence & Scoring Engine
- **`server/src/db/models/Counter.ts` → `getNextSequence()`**: Uses MongoDB atomic `$inc` on `ball:<matchId>` to guarantee strictly increasing sequence numbers even under concurrent calls.
- **`server/src/services/ballEngine.ts` → `generateNextBall()`**: Serialized per match via an in-memory promise mutex. Persists the ball document **first**, computes the authoritative scoreboard, broadcasts immediately to WebSocket clients, triggers prediction scoring on over completion, and enqueues non-blocking commentary (GroqCloud on wickets/boundaries, deterministic otherwise).
- **`server/src/services/scoring.ts` → `computeInningsScoreboard()`**: Pure function converting persisted deliveries into runs, wickets, legal balls, cricket overs notation (`10.3`), run rate (legal balls only), extras breakdown, batter/bowler tables, and active crease state.

## 3. Real-Time WebSocket & Replay
- **`server/src/services/wsHub.ts` → `handleConnection()`**: Single-instance native `ws` hub implementing race-safe subscribe-and-replay:
  1. Adds the client in `replaying: true` mode with an empty `buffer` before querying MongoDB.
  2. Live broadcasts arriving during the DB query are appended to `client.buffer`.
  3. Sends persisted deliveries where `seq > since` in ascending order.
  4. Synchronously sorts and drains `client.buffer`, skipping duplicates (`seq <= lastSentSeq`).
  5. Flips `replaying = false` for seamless live streaming.
- **`client/src/lib/wsClient.ts` → `MatchWebSocketClient`**: Tracks `lastSeq` across reconnects and automatically reconnects with exponential backoff using `/ws?matchId=<id>&since=<lastSeq>`.

## 4. Security & Roles
- **`server/src/routes/auth.ts`**: Zod schema picks only `email`, `password`, and `name`. Public signup always writes `role: 'fan'`.
- **`server/src/middleware/auth.ts`**: Verifies JWT signature and re-fetches user metadata/role from MongoDB before allowing access to protected routes (`requireAuth`, `requireAdmin`).

## 5. Predictions & Fan Chat
- **`server/src/services/predictions.ts`**: Prevents late predictions by checking if any ball exists in `(matchId, cycle, innings, over)`. Enforces uniqueness at the database level via compound unique index. Scores exact (`10`), adjacent (`3`), and miss (`0`) points on over completion and broadcasts leaderboard updates.
- **`server/src/middleware/rateLimit.ts` + `server/src/routes/chat.ts`**: Sliding window enforces 5 messages per 10s per user (`429`). `moderateChatMessage()` runs fast deterministic safety checks first plus optional GroqCloud moderation and rejects abusive content with HTTP `422`.

## 6. Grounded GroqCloud AI Pipeline
- **`server/src/services/ai/provider.ts`**: Backend-only GroqCloud OpenAI-compatible REST adapter (`GROQ_API_KEY`, `GROQ_MODEL`, default `openai/gpt-oss-120b`) with `Authorization: Bearer`, `AbortController` timeouts, local RPM throttling (`AI_MAX_REQUESTS_PER_MINUTE`), `429` cooldown (`Retry-After`), exponential backoff with jitter, and transparent fallback reporting (`provider: 'none'` when unset).
- **`server/src/services/ai/commentary.ts` → `CommentaryQueue`**: Non-dropping, deduplicated, ascending-order asynchronous worker queue with exponential backoff retries and startup recovery (`recoverPendingCommentary()`).
- **`server/src/services/ai/inningsSummary.ts`**: Generates and persists exactly 3 grounded highlights once per completed innings (`InningsSummaryModel` unique index on `{ matchId, cycle, innings }`).
- **`server/src/services/ai/askMatch.ts` → `askTheMatch()`**: Builds a compact factual evidence JSON from MongoDB + `scoring.ts`, rejects out-of-scope/prompt-injection inputs upfront, instructs GroqCloud to use only the evidence, and checks returned numbers against the evidence to prevent hallucinations.
