# Krikbuzz Live — Real-Time Cricket Match Centre

A production-quality, full-stack real-time cricket match centre featuring a continuously running live demo match (`demo`), race-safe WebSocket replay, over-run predictions with a live leaderboard, rate-limited & moderated fan chat, asynchronous ball-by-ball AI commentary, and evidence-grounded **Ask the Match** Q&A.

---

## Features

### Mandatory Features (Completed)
- **Live Scoreboard & Simulator (`matchId: demo`)**: Continuously generates realistic T20 deliveries every ~2.5s, persists every ball (including wides & no-balls) before broadcasting, and rolls through innings/match cycles indefinitely.
- **Authoritative Scoring Engine**: Single source of truth deriving runs, wickets, legal balls, cricket overs notation (`10.3`), run rate (legal balls only), extras breakdown, batter/bowler stats, and crease state from persisted deliveries.
- **Race-Safe WebSocket Hub (`/ws?matchId=<id>&since=<seq>`)**: Native `ws` server implementing a buffer → replay → synchronous drain → live handoff with zero gaps, zero duplicates, ping/pong heartbeats, and 1 MB backpressure protection.
- **Authentication & Server-Side RBAC**: `bcryptjs` password hashing, JWT auth, Zod validation, `fan`/`admin` roles enforced strictly on the backend (public signup always creates `fan`), admin bootstrap via environment variables.
- **Over Predictions & Live Leaderboard**: Predictions for upcoming 1-based overs (`0-5`, `6-10`, `11+`), locked automatically once the over begins, DB-enforced uniqueness per fan per over/innings/cycle, 10/3/0 scoring on over completion, real-time leaderboard broadcast.
- **Fan Chat & Moderation**: Match-specific real-time chat with 5 messages / 10 seconds sliding-window rate limiting (`HTTP 429`), server-side moderation returning `HTTP 422` on abusive content, persisted and broadcast.
- **Non-Blocking Ball-by-Ball AI Commentary**: Bounded-concurrency async queue generates one concise line per delivery grounded strictly in that ball's data. Slow/unavailable AI never blocks ball delivery.
- **Grounded Ask the Match**: Queries persisted DB data + backend stats engine, applies prompt-injection guards, verifies numeric grounding, and replies `"I cannot determine that from the currently available match data."` when data is unavailable.
- **Responsive Mobile-First UI**: Dark navy broadcast dashboard with live status, reconnection indicator, ball-by-ball timeline, full scorecard, predictions, leaderboard, fan chat, Ask AI, auth modal, and admin simulation controls.

### Bonus Features (Completed)
- **PWA + Offline Scorecard Caching**: Valid `manifest.webmanifest`, service worker app-shell caching (`sw.js`), and `localStorage` scorecard snapshot with clear stale-data banner when offline.
- **Voice Input for Ask the Match**: Web Speech API microphone button (on supported browsers).
- **AI Innings Snapshot**: 3 grounded innings highlights displayed beneath the scoreboard.
- **Optional Redis Pub/Sub Bridge**: Ready for multi-instance horizontal WebSocket scaling via `REDIS_URL` while running cleanly in single-instance mode without it.

---

## Technology Stack

- **Frontend**: React 18, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js (≥20), Express 4, TypeScript, Native `ws` WebSocket server
- **Database**: MongoDB with Mongoose 8 (plus `mongodb-memory-server` for automated tests and optional local dev)
- **Auth & Security**: `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `zod`
- **AI Adapter**: Secure backend adapter supporting Gemini, Groq, and OpenRouter (with explicit deterministic fallback when no API key is configured)
- **Testing & QA**: Vitest, Supertest, ESLint, custom 50-client WebSocket load test script

---

## Prerequisites

- Node.js `>= 20` and npm
- MongoDB instance (Atlas or local) — *or* set `ALLOW_IN_MEMORY_DB=true` for zero-setup local testing
- Optional: API key for Gemini, Groq, or OpenRouter to enable live LLM responses

---

## Installation & Local Development

```bash
# 1. Install dependencies
npm install

# 2. Create environment file
cp .env.example .env
# Edit .env with your MONGODB_URI, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, and optional AI key.
# For quick local testing without MongoDB: set ALLOW_IN_MEMORY_DB=true

# 3. Start backend dev server (port 3001, includes live demo simulator & /ws)
npm run dev

# 4. In a second terminal, start Vite frontend dev server (port 5173, proxies /api & /ws)
npm run dev:client
```

Open `http://localhost:5173` in your browser.

### Production Build & Single-Service Run

```bash
npm run build
npm start
```

The single persistent Node.js server serves:
- Built React SPA (`dist/`)
- REST API (`/api/*`)
- Native WebSocket feed (`/ws?matchId=<id>&since=<seq>`)

---

## Environment Variables

See [`.env.example`](.env.example) for the complete list:

| Variable | Description | Default |
| --- | --- | --- |
| `NODE_ENV` | `development` \| `test` \| `production` | `development` |
| `PORT` | HTTP/WebSocket server port | `3001` |
| `CORS_ORIGIN` | Allowed origins (comma-separated in production) | `http://localhost:5173` |
| `MONGODB_URI` | MongoDB connection string (required in production) | — |
| `ALLOW_IN_MEMORY_DB` | Use in-memory MongoDB for local dev/demo | `false` |
| `JWT_SECRET` | Secret signing key (≥32 chars required in production) | dev fallback |
| `JWT_EXPIRES_IN` | JWT expiration | `7d` |
| `ADMIN_EMAIL` | Admin account email bootstrapped on startup | — |
| `ADMIN_PASSWORD` | Admin account password bootstrapped on startup (≥8 chars) | — |
| `DEMO_SIMULATOR_ENABLED` | Run continuous `demo` match simulator | `true` |
| `DEMO_BALL_INTERVAL_MS` | Delay between demo deliveries | `2500` |
| `AI_PROVIDER` | `auto` \| `gemini` \| `groq` \| `openrouter` \| `none` | `auto` |
| `AI_MODEL` | Optional model override | provider default |
| `AI_TIMEOUT_MS` | Timeout per AI call (ms) | `8000` |
| `AI_COMMENTARY_CONCURRENCY` | Max parallel commentary jobs | `2` |
| `GEMINI_API_KEY` | Gemini API key (backend only) | — |
| `GROQ_API_KEY` | Groq API key (backend only) | — |
| `OPENROUTER_API_KEY` | OpenRouter API key (backend only) | — |
| `REDIS_URL` | Optional Redis URL for multi-instance WS scaling | — |

### Admin Account Bootstrap
Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` (or hosting environment variables). On startup, `bootstrapAdminAccount()` securely hashes the password (`bcryptjs` cost 12) and creates or updates the `admin` account. Public signup (`POST /api/auth/signup`) **always** creates a `fan` account.

### Test Account Creation
No hardcoded credentials are shipped in source code. To create a test fan account:
- Use the **Sign up** dialog in the UI, or:
```bash
curl -X POST http://localhost:3001/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"name":"Demo Fan","email":"fan@example.com","password":"Password123!"}'
```

---

## API & WebSocket Contract

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Creates `fan` account; returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Authenticates user; returns `{ token, user }` |
| `GET` | `/api/auth/me` | Bearer JWT | Returns current authenticated user |
| `GET` | `/api/matches` | Public | Lists matches including always-live `demo` |
| `GET` | `/api/matches/:id` | Public | Returns match metadata and derived scoreboard |
| `GET` | `/api/matches/:id/balls?since=:seq` | Public | Returns `{ balls: [...] }` with `seq > since` ascending (includes illegal deliveries) |
| `GET` | `/api/matches/:id/commentary` | Public | Recent persisted commentary records |
| `GET` | `/api/matches/:id/summary` | Public | 3 grounded innings highlights |
| `POST` | `/api/matches/:id/predictions` | Bearer JWT | Submits `{ innings, over, bucket }` (`0-5`\|`6-10`\|`11+`) |
| `GET` | `/api/matches/:id/predictions/me` | Bearer JWT | Current user's predictions for active cycle |
| `GET` | `/api/matches/:id/leaderboard` | Public | Live ranked prediction leaderboard |
| `GET` | `/api/matches/:id/chat` | Public | Recent accepted chat messages |
| `POST` | `/api/matches/:id/chat` | Bearer JWT | Sends `{ text }`; rate limit 5/10s (`429`); moderation block (`422`) |
| `POST` | `/api/matches/:id/ask` | Public | `{ question }` → `{ answer, source, provider, evidenceUsed }` |
| `POST` | `/api/matches/:id/simulate` | Admin JWT | Controlled ball generation via the same engine |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Replays missed balls ascending, drains buffered live events, streams live `{ type: "ball", seq, ... }` |

---

## Verification & Actual Test Results

### Automated Tests & Checks

```bash
npm run typecheck   # Strict TS check (client + server)
npm run lint        # ESLint (0 errors, 0 warnings)
npm run build       # Production Vite + tsc server build
npm test            # Vitest + Supertest + real Mongoose (in-memory MongoDB)
```

Actual run results (recorded on this repository):
- **`npm run typecheck`**: Passed (0 errors)
- **`npm run lint`**: Passed (0 errors, 0 warnings)
- **`npm run build`**: Passed (`dist/index.html` 1.16 kB, `dist/assets/index-*.js` 214.59 kB / 63.38 kB gzip, `dist/assets/index-*.css` 43.69 kB / 7.94 kB gzip, `dist-server/` compiled cleanly)
- **`npm test`**: **6/6 test files passed, 13/13 tests passed**
  - `tests/auth.test.ts` (4 passed): health contract, signup hashing + role escalation block, login valid/invalid, admin-only simulate enforcement
  - `tests/scoring_and_feed.test.ts` (3 passed): cricket over notation, legal-ball run rate, extras/wickets persistence & `since` filter, `demo` match listing
  - `tests/websocket_replay.test.ts` (2 passed): strict replay ordering without gaps/duplicates, concurrent buffer-replay-live handoff
  - `tests/predictions.test.ts` (1 passed): bucket validation, duplicate rejection, lock enforcement after over start, 10/3/0 scoring & leaderboard ranking
  - `tests/chat_moderation.test.ts` (1 passed): chat persistence + WS broadcast, `HTTP 422` abusive content block, `HTTP 429` rate limit (>5/10s)
  - `tests/ai_grounded.test.ts` (2 passed): non-blocking async commentary persistence, grounded Ask the Match + refusal of unsupported & prompt-injection queries

### 50-Client WebSocket Load Test

Reproduce against a running server:
```bash
WS_URL=ws://127.0.0.1:3001/ws MATCH_ID=demo CLIENTS=50 OBSERVE_MS=10000 node scripts/loadtest-ws.mjs
```

Actual measured run (`PORT=3099`, `ALLOW_IN_MEMORY_DB=true`, `DEMO_BALL_INTERVAL_MS=1000`, `CLIENTS=50`, `OBSERVE_MS=9000`):
- **Connected clients**: `50 / 50`
- **Highest seq observed**: `10`
- **Balls received per client**: min `10` / max `10` (`500` total deliveries)
- **Total duplicates**: `0`
- **Missing deliveries**: `0`
- **Out-of-order events**: `0`
- **Delivery latency**: min `8 ms`, avg `74 ms`, p95 `598 ms`, max `689 ms` (all under 1 second)
- **Reconnect replay check (`since=7`)**: received `[8, 9, 10]` — strictly ascending, zero duplicates

> Note: A 100,000-user load test was **not** executed. See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the horizontal scaling design to support 100,000 concurrent fans.

---

## AI Provider Configuration & Usage Log

### Live LLM Setup
To enable live LLM responses, configure any **one** of these keys in `.env` / hosting dashboard (backend only — never exposed to Vite/browser bundles):
- `GEMINI_API_KEY` (default model: `gemini-2.0-flash`)
- `GROQ_API_KEY` (default model: `llama-3.1-8b-instant`)
- `OPENROUTER_API_KEY` (default model: `meta-llama/llama-3.1-8b-instruct:free`)

When no API key is configured, the backend explicitly uses deterministic fallbacks (`source: "fallback"`) so all features remain functional and honest without pretending fallback responses are LLM-generated.

### AI Usage Log
| Feature | Provider Adapter | Fallback Behavior | Guardrails |
| --- | --- | --- | --- |
| Ball-by-ball commentary | `server/src/services/ai/commentary.ts` | Deterministic single-line cricket template (`template-v1`) | Bounded async queue, 5s timeout, delivery-only JSON input |
| Chat moderation | `server/src/services/ai/moderation.ts` | Regex abuse/slur/threat filter | Deterministic check runs first; returns `HTTP 422` on block; 4s timeout |
| Ask the Match | `server/src/services/ai/askMatch.ts` | Evidence-backed deterministic lookup (`evidence-lookup-v1`) | Out-of-scope & prompt-injection gate, numeric fact verification |
| Innings highlights | `server/src/routes/matches.ts` | Top batter/bowler/score deterministic highlights | Grounded JSON stats input |

---

## Deployment

This app requires a **persistent Node.js host** that supports long-lived WebSocket connections (do **not** deploy `/ws` to serverless-only functions).

Included deployment manifests:
- [`Dockerfile`](Dockerfile) — Multi-stage Alpine production image with `/api/health` healthcheck
- [`render.yaml`](render.yaml) — Render Web Service blueprint (persistent Docker service)
- [`railway.json`](railway.json) — Railway Docker deployment config

Required hosting environment variables: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DEMO_SIMULATOR_ENABLED=true`, `DEMO_BALL_INTERVAL_MS=2500`, and optionally `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `REDIS_URL`.

> **Deployment status**: This workspace does not have hosting platform credentials or a MongoDB Atlas URI configured, so no live production URL has been deployed or claimed. See [`ARCHITECTURE.md`](ARCHITECTURE.md) and [`WALKTHROUGH.md`](WALKTHROUGH.md) for architecture and code walkthrough notes.
