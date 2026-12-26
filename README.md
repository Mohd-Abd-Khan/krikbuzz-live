# Krikbuzz Live — Real-Time Cricket Match Centre

A production-quality, full-stack real-time cricket match centre featuring a continuously running live demo match (`demo`), race-safe WebSocket replay, over-run predictions with a live leaderboard, rate-limited & moderated fan chat, asynchronous ball-by-ball commentary, and evidence-grounded **Ask the Match** Q&A.

---

## Features

### Mandatory Features (Completed)
- **Live Scoreboard & Simulator (`matchId: demo`)**: Continuously generates realistic T20 deliveries every ~2.5s, persists every ball (including wides & no-balls) before broadcasting, and rolls through innings/match cycles indefinitely.
- **Authoritative Scoring Engine**: Single source of truth deriving runs, wickets, legal balls, cricket overs notation (`10.3`), run rate (legal balls only), extras breakdown, batter/bowler stats, and crease state from persisted deliveries.
- **Race-Safe WebSocket Hub (`/ws?matchId=<id>&since=<seq>`)**: Native `ws` server implementing a buffer → replay → synchronous drain → live handoff with zero gaps, zero duplicates, ping/pong heartbeats, and 1 MB backpressure protection.
- **Authentication & Server-Side RBAC**: `bcryptjs` password hashing, JWT auth, Zod validation, `fan`/`admin` roles enforced strictly on the backend (public signup always creates `fan`), admin bootstrap via environment variables.
- **Over Predictions & Live Leaderboard**: Predictions for upcoming 1-based overs (`0-5`, `6-10`, `11+`), locked automatically once the over begins, DB-enforced uniqueness per fan per over/innings/cycle, 10/3/0 scoring on over completion, real-time leaderboard broadcast.
- **Fan Chat & Moderation**: Match-specific real-time chat with 5 messages / 10 seconds sliding-window rate limiting (`HTTP 429`), server-side moderation returning `HTTP 422` on abusive content, persisted and broadcast.
- **Non-Blocking Ball-by-Ball AI Commentary**: Bounded-concurrency async queue uses GroqCloud (`openai/gpt-oss-120b`) only for key moments (wickets & boundaries) to conserve free-tier quota, while ordinary deliveries get instant deterministic commentary. Slow/unavailable Groq never blocks ball delivery.
- **Grounded Ask the Match**: Queries persisted DB data + backend stats engine, applies prompt-injection guards, verifies numeric grounding, and replies `"I cannot determine that from the currently available match data."` when data is unavailable.
- **Responsive Mobile-First UI**: Dark navy broadcast dashboard with live status, reconnection indicator, ball-by-ball timeline, full scorecard, predictions, leaderboard, fan chat, Ask AI, auth modal, and admin simulation controls.

### Bonus Features (Completed)
- **PWA + Offline Scorecard Caching**: Valid `manifest.webmanifest`, service worker app-shell caching (`sw.js`), and `localStorage` scorecard snapshot with clear stale-data banner when offline.
- **Voice Input for Ask the Match**: Web Speech API microphone button (on supported browsers).
- **Innings Snapshot Highlights**: 3 grounded innings highlights displayed beneath the scoreboard.

---

## Technology Stack

- **Frontend**: React 18, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js (≥20), Express 4, TypeScript, native `ws` WebSocket server
- **Database**: MongoDB Atlas with Mongoose 9 (`mongodb-memory-server` used only for automated tests and opt-in local dev)
- **Auth & Security**: `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `zod`
- **AI Provider**: GroqCloud API (`https://api.groq.com/openai/v1/chat/completions`, backend-only REST adapter with transparent deterministic fallback when `GROQ_API_KEY` is unset)
- **Deployment Target**: Render Web Service (single persistent Docker container)
- **Testing & QA**: Vitest, Supertest, ESLint, custom 50-client WebSocket load test script

---

## Prerequisites

- Node.js `>= 20` and npm
- MongoDB Atlas connection URI (required in production) — *or* set `ALLOW_IN_MEMORY_DB=true` for local development without Atlas
- Optional: GroqCloud API key (`GROQ_API_KEY`) to enable live LLM commentary on wickets/boundaries, innings summaries, moderation, and Ask the Match responses

---

## Local Development vs. Production Configuration

| Aspect | Local Development | Production (Render) |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` |
| Database | MongoDB Atlas URI **or** `ALLOW_IN_MEMORY_DB=true` | **`MONGODB_URI` mandatory** (in-memory fallback is strictly forbidden) |
| `JWT_SECRET` | Optional dev fallback | **Mandatory, ≥32 characters** |
| `GROQ_API_KEY` | Optional (deterministic fallback if unset) | Optional (deterministic fallback if unset) |
| Frontend serving | Vite dev server (`:5173`) proxying `/api` & `/ws` to `:3001` | Built `dist/` served directly by Node.js Express server |

---

## Installation & Local Commands

```bash
# 1. Install dependencies
npm install

# 2. Copy placeholder env template
cp .env.example .env
# Edit .env (for quick local testing without Atlas, set ALLOW_IN_MEMORY_DB=true)

# 3. Start backend dev server (http://localhost:3001, includes live demo simulator & /ws)
npm run dev

# 4. In a second terminal, start Vite frontend dev server (http://localhost:5173)
npm run dev:client
```

### Production Build & Single-Service Run

```bash
npm run build
npm start
```

The single persistent Node.js server binds `0.0.0.0:$PORT` and serves the compiled React SPA (`dist/`), REST API (`/api/*`), and native WebSocket feed (`/ws?matchId=<id>&since=<seq>`).

---

## Environment Variables

See [`.env.example`](.env.example) (placeholders only) and [`SETUP_CHECKLIST.md`](SETUP_CHECKLIST.md):

| Variable | Required in Prod | Default | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | Set to `production` on Render |
| `PORT` | Provided by Render | `3001` | HTTP & WebSocket server port |
| `MONGODB_URI` | **Yes** | — | MongoDB Atlas SRV connection string |
| `JWT_SECRET` | **Yes** | dev fallback | Random secret, ≥32 chars (`generateValue: true` in `render.yaml`) |
| `ADMIN_NAME` | No | `Match Admin` | Display name for bootstrapped admin account |
| `ADMIN_EMAIL` | For admin login | — | Email for bootstrapped admin account |
| `ADMIN_PASSWORD` | For admin login | — | Password (≥8 chars) for bootstrapped admin account |
| `GROQ_API_KEY` | Optional | — | GroqCloud API key (backend only, never exposed to client) |
| `GROQ_MODEL` | Optional | `openai/gpt-oss-120b` | Active GroqCloud model override |
| `AI_MAX_REQUESTS_PER_MINUTE` | Optional | `8` | Local free-tier RPM throttle guard |
| `CORS_ORIGIN` | Optional | `http://localhost:5173` | Allowed origins (comma-separated) |
| `ALLOW_IN_MEMORY_DB` | Dev/test only | `false` | Ignored and forbidden when `NODE_ENV=production` |
| `DEMO_SIMULATOR_ENABLED` | Optional | `true` | Runs continuous `demo` match simulator |
| `DEMO_BALL_INTERVAL_MS` | Optional | `2500` | Delay between demo deliveries in ms |

### Admin Account Bootstrap
Set both `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` or Render Environment Variables. On startup, `bootstrapAdminAccount()` hashes the password with `bcryptjs` (cost 12) and idempotently creates or updates the `admin` account. Public signup (`POST /api/auth/signup`) **always** creates a `fan` account.

---

## MongoDB Atlas & GroqCloud Setup

- **MongoDB Atlas**: Create a cluster and DB user, allow Render network access, and paste the SRV string into `MONGODB_URI` (replacing `<username>` and `<password>`).
- **GroqCloud API**: Create a free API key at `https://console.groq.com/keys` and set `GROQ_API_KEY` on the backend only (default model: `openai/gpt-oss-120b`). Do **not** add any `VITE_` prefix. Free-tier quotas are organization-specific and tight (check `https://console.groq.com/settings/limits`); this app throttles requests (`AI_MAX_REQUESTS_PER_MINUTE=8`), uses Groq only for wickets/boundaries/summaries/Ask AI/moderation, and transparently falls back to deterministic logic (`source: "fallback"`) when `GROQ_API_KEY` is unset or rate-limited.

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

## Verification & Phase 3 Results (Fresh Run)

```bash
npm run lint        # ESLint (0 errors, 0 warnings)
npm run typecheck   # Strict TS check (client + server)
npm run build       # Production Vite + tsc server build
npm test            # Vitest + Supertest + real Mongoose (in-memory MongoDB)
```

- **`npm run lint`**: Passed (0 errors, 0 warnings)
- **`npm run typecheck`**: Passed (0 errors)
- **`npm run build`**: Passed (`dist/index.html` 1.16 kB, `dist/assets/index-5lq0FRXZ.js` 215.14 kB / 63.48 kB gzip, `dist/assets/index-Da2diLZz.css` 43.69 kB / 7.94 kB gzip, `dist-server/` clean)
- **`npm test`**: **7/7 test files passed, 17/17 tests passed**
  - Covers auth/RBAC, scoring/legal-ball RR, WS replay & buffer handoff, next-over & future-innings prediction rejection, duplicate prediction/lock/10-3-0 scoring, chat rate limit (429) & moderation (422), GroqCloud free-tier key-event gating, 401/403/429 cooldown/timeout/network/invalid payload mocks, commentary deduplication & restart recovery, innings transition (`innings_change`), and persisted 3-highlight innings summaries (G2).
- **50-Client WebSocket Disconnect/Reconnect Stress Test** (`PORT=3097`, `ALLOW_IN_MEMORY_DB=true`, `DEMO_BALL_INTERVAL_MS=800`, `CLIENTS=50`, `DISCONNECT_SUBSET=10`, `OBSERVE_MS=8000`):
  - Connected clients: **50 / 50**
  - Highest seq observed: **14** (`min: 14`, `max: 14` balls per client — 700 total deliveries)
  - Total duplicates: **0** | Missing deliveries: **0** | Out-of-order events: **0**
  - Mid-stream disconnect/reconnect recovery: **10 / 10** clients recovered every missed ball cleanly
  - Delivery latency (includes replayed balls for the 10 offline clients): min **14 ms**, avg **126 ms**, p95 **673 ms**, max **3107 ms** (max reflects the ~3.2s intentional disconnect replay window; live deliveries were well under 1s)

## AI Usage

This project was developed with AI engineering assistance (Antigravity coding agent) for scaffolding, implementation, auditing, defect remediation, documentation, and automated testing. Runtime AI features inside Krikbuzz Live use the GroqCloud API (`openai/gpt-oss-120b`, backend-only via `GROQ_API_KEY`) with free-tier throttling and honest deterministic fallbacks (`source: "fallback"`) when no API key is configured. All code and tests were executed and verified locally in this repository.

> Note: A 100,000-user load test was **not** performed. See [`ARCHITECTURE.md`](ARCHITECTURE.md) for future scaling considerations.

---

## Render Deployment Instructions

1. Push the repository to GitHub (`https://github.com/Mohd-Abd-Khan/krikbuzz-live`).
2. In Render, create a new **Blueprint** (reads [`render.yaml`](render.yaml)) or a **Docker Web Service** using [`Dockerfile`](Dockerfile).
3. Configure the secret environment variables in Render Dashboard (`sync: false` in `render.yaml`): `MONGODB_URI`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optional `GROQ_API_KEY`. (`JWT_SECRET` is auto-generated by Render.)
4. Deploy and verify `GET /api/health` returns `{ "status": "ok" }`.

> **Availability Note**: Render **Free** web services sleep after inactivity and interrupt continuous WebSocket streams. For uninterrupted 24/7 availability of the live `demo` match, use a persistent paid tier such as Render **Starter** (configured in `render.yaml`).
> **Current Deployment Status**: Not deployed yet — awaiting `GROQ_API_KEY`, real production admin credentials, and Render service connection. See [`SETUP_CHECKLIST.md`](SETUP_CHECKLIST.md).
