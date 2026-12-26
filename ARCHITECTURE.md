# Krikbuzz Live — Architecture

## 1. System Architecture Diagram

```mermaid
flowchart LR
    Browser["React + TypeScript + Vite Client\n(PWA + Offline Cache)"]
    WS["Native WebSocket (/ws?matchId=<id>&since=<seq>)"]
    API["Express REST API (/api/*)"]
    Static["Static SPA Assets (/dist)"]

    subgraph NodeServer["Single Persistent Node.js Service (Render Web Service)"]
        App["Express App + Helmet + CORS + Zod"]
        Auth["JWT + bcrypt Auth / RBAC"]
        Sim["Demo Match Simulator\n(matchId='demo', 2.5s interval)"]
        Engine["Ball Engine + Atomic Counter\n(persist-before-broadcast)"]
        Scoring["Authoritative Scoring Engine"]
        Pred["Prediction Locker & Scorer\n(10 / 3 / 0 points)"]
        Mod["Chat Rate Limiter (5/10s)\n& Moderation"]
        Hub["Race-Safe WebSocket Hub\n(Buffer -> Replay -> Drain -> Live)"]
        AIQueue["Non-Blocking Commentary Queue\n(Bounded Concurrency)"]
        Ask["Grounded Ask the Match\n(Evidence JSON + Guardrails)"]
    end

    DB[("MongoDB Atlas\n(Mongoose Models + Unique Indexes)")]
    Groq["GroqCloud API\n(Backend-only, free-tier throttled + fallback)"]

    Browser -->|HTTP REST| API
    Browser -->|WebSocket| WS
    Browser -->|GET /*| Static

    API --> App
    App --> Auth
    App --> Pred
    App --> Mod
    App --> Ask

    Sim --> Engine
    Engine --> DB
    Engine --> Scoring
    Engine --> Hub
    Engine --> Pred
    Engine --> AIQueue

    AIQueue --> Groq
    AIQueue --> DB
    AIQueue --> Hub

    Mod --> Groq
    Mod --> DB
    Mod --> Hub

    Ask --> DB
    Ask --> Scoring
    Ask --> Groq

    WS <--> Hub
```

## 2. Component Responsibilities

| Component | Path | Responsibility |
| --- | --- | --- |
| Express App Factory | `server/src/app.ts` | Security headers, CORS, JSON parsing, API mounting, production static SPA serving (`dist/`) |
| Entrypoint | `server/src/index.ts` | Connects MongoDB, bootstraps admin account, ensures `demo` match, binds `0.0.0.0:$PORT`, attaches WS hub, starts simulator, graceful shutdown |
| Environment Config | `server/src/config/env.ts` | Zod-validated env config; strictly requires `MONGODB_URI` and strong `JWT_SECRET` in production; forbids in-memory DB in production |
| Scoring Engine | `server/src/services/scoring.ts` | Pure, single source of truth deriving totals, wickets, legal balls, cricket overs notation (`10.3`), run rate, batter/bowler stats from persisted deliveries |
| Ball Engine | `server/src/services/ballEngine.ts` | Per-match mutex, atomic sequence counter, persists ball before broadcasting, handles innings transitions and demo cycle rollovers |
| Demo Simulator | `server/src/services/simulator.ts` | Idempotent continuous loop generating realistic deliveries every ~2.5s for `matchId='demo'` |
| WebSocket Hub | `server/src/services/wsHub.ts` | Exact `/ws` endpoint, match rooms, race-safe buffer-replay-drain protocol, ping/pong heartbeat, 1 MB backpressure guard |
| Predictions | `server/src/services/predictions.ts` | Bucket validation (`0-5`, `6-10`, `11+`), lock enforcement once over starts, duplicate rejection, 10/3/0 scoring, leaderboard aggregation |
| GroqCloud AI Adapter | `server/src/services/ai/provider.ts` | Timeout-protected GroqCloud OpenAI-compatible REST adapter (`GROQ_API_KEY`, `GROQ_MODEL`, RPM throttle, 429 cooldown + jitter backoff) |
| AI Commentary | `server/src/services/ai/commentary.ts` | Bounded-concurrency async queue; never blocks live ball broadcast |
| Chat Moderation | `server/src/services/ai/moderation.ts` | Deterministic safety checks (primary) + GroqCloud moderation (secondary); returns HTTP `422` on blocked content |
| Ask the Match | `server/src/services/ai/askMatch.ts` | Evidence-only grounded Q&A with prompt-injection guards and numeric hallucination checks |

## 3. Database Schema & Indexing

- **`users`**: `email` (unique, indexed), `passwordHash`, `name`, `role` (`fan` | `admin`).
- **`counters`**: `_id` (`"ball:<matchId>"`), `seq` (atomically incremented via `findOneAndUpdate({ $inc: { seq: 1 } })`).
- **`matches`**: `matchId` (unique, indexed), `title`, `teamA`, `teamB`, `status`, `cycle`, `currentInnings`, `battingTeam`, `bowlingTeam`, `lastSeq`, `oversPerInnings`.
- **`balls`**: `matchId`, `cycle`, `innings`, `seq`, `over` (1-based), `ball`, `batter`, `nonStriker`, `bowler`, `batterRuns`, `extras`, `totalRuns`, `extraType`, `isWicket`, `wicket`, `isLegal`, `commentary`, `commentarySource`, `timestamp`.
  - **Unique Index**: `{ matchId: 1, seq: 1 }`
  - **Query Index**: `{ matchId: 1, cycle: 1, innings: 1, over: 1, seq: 1 }`
- **`predictions`**: `matchId`, `cycle`, `userId`, `userName`, `innings`, `over`, `bucket`, `actualRuns`, `actualBucket`, `points`, `status`, `scoredAt`.
  - **Unique Index**: `{ matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 }`
- **`chatmessages`**: `matchId`, `userId`, `userName`, `userRole`, `text`, `moderatedBy`, `createdAt`.
  - **Query Index**: `{ matchId: 1, createdAt: -1 }`
- **`commentaries`**: `matchId`, `seq`, `innings`, `over`, `ball`, `text`, `source`, `provider`, `model`.
  - **Unique Index**: `{ matchId: 1, seq: 1 }`
- **`inningssummaries`**: `matchId`, `cycle`, `innings`, `battingTeam`, `bowlingTeam`, `totalRuns`, `wickets`, `overs`, `runRate`, `highlights` (validated length = 3), `source`, `provider`, `modelName`.
  - **Unique Index**: `{ matchId: 1, cycle: 1, innings: 1 }`

## 4. Race-Safe WebSocket Replay Flow

1. Client connects to `/ws?matchId=demo&since=42`.
2. Server registers client in the `demo` room with `replaying = true`, `lastSentSeq = 42`, and an empty `buffer[]` **before** querying MongoDB.
3. While MongoDB fetches `{ matchId: 'demo', seq: { $gt: 42 } }` sorted ascending, any live ball broadcast (`seq = 45, 46`) is appended to `client.buffer`.
4. Historical balls (`43, 44, 45`) are sent sequentially, advancing `lastSentSeq`.
5. Buffered events are sorted ascending and drained synchronously: `seq = 45` is skipped (duplicate), `seq = 46` is delivered.
6. Client flips to `replaying = false`; live delivery continues with zero gaps and zero duplicates.

## 5. Ball Processing & Non-Blocking AI Pipeline

1. Simulator or admin endpoint calls `generateNextBall(matchId)`.
2. Per-match mutex serializes state progression.
3. Atomic counter allocates next `seq`.
4. Delivery document is persisted to MongoDB **before** any broadcast.
5. `scoring.ts` recomputes authoritative scoreboard from persisted cycle deliveries.
6. `wsHub.broadcast` immediately sends `{ type: "ball", seq, ... }` to all connected fans.
7. If the over completed, `scoreCompletedOver` runs asynchronously and broadcasts `{ type: "leaderboard", ... }`.
8. `commentaryQueue.enqueue(ball)` schedules one-line commentary asynchronously — calling GroqCloud only for wickets & boundaries to conserve free-tier quota — with bounded concurrency and timeout, persisting and broadcasting `{ type: "commentary", seq, text }` separately.

## 6. Prediction Scoring Flow

- Allowed buckets: `0-5`, `6-10`, `11+` (1-based `over` and `innings`).
- Submission rejects immediately with HTTP `409` if any ball exists for `(matchId, cycle, innings, over)` or if the fan already predicted that over.
- When an over completes (6 legal balls or innings end), actual runs are summed from persisted deliveries and mapped to a bucket:
  - Exact match: **10 points**
  - Adjacent bucket: **3 points**
  - Non-adjacent (`0-5` vs `11+`): **0 points**

## 7. Security Design

- Public signup strictly ignores any client-supplied `role` and always persists `role: 'fan'`.
- Admin account is bootstrapped solely via `ADMIN_EMAIL` / `ADMIN_PASSWORD` environment variables.
- Passwords hashed with `bcryptjs` (cost 10 for users, 12 for bootstrapped admin).
- `requireAuth` re-reads the user document from MongoDB so revoked accounts cannot keep using stale JWTs.
- All request bodies validated via Zod.
- Chat enforces sliding-window rate limit (5 messages / 10s per user) and server-side moderation returning HTTP `422`.
- All secrets (`MONGODB_URI`, `JWT_SECRET`, `ADMIN_PASSWORD`, `GROQ_API_KEY`) stay strictly on the backend.
- Production mode (`NODE_ENV=production`) refuses to start without a real `MONGODB_URI` and a `JWT_SECRET` of at least 32 characters.

## 8. Future Scaling Considerations (100,000 Concurrent Fans)

The deployed application runs as a single persistent Node.js Web Service on Render with no required external broker. To scale beyond a single instance toward **100,000 concurrent fans**, a future evolution would:

1. **Horizontal WebSocket Gateways**: Run multiple stateless Node.js gateway instances behind an L4/L7 load balancer supporting WebSockets (5,000–10,000 connections per instance).
2. **Event Fan-Out Bus**: Introduce a pub/sub broker (e.g., Redis Pub/Sub or NATS) so the single simulator/ingestion worker publishes once and every gateway fans out to its local sockets.
3. **Edge Serialization**: JSON is already serialized once per broadcast and `perMessageDeflate` is disabled to avoid per-client zlib CPU spikes.
4. **Replay Offload**: Cache recent hot deliveries (`since=:seq`) in a bounded in-memory ring buffer or external cache to absorb reconnect storms without overwhelming MongoDB.
5. **Backpressure & AI Isolation**: Keep per-socket `bufferedAmount` limits (implemented at 1 MB) and move GroqCloud commentary/moderation jobs to dedicated background workers.

## 9. Architectural Trade-Offs

- **Single Render Web Service (REST + WS + Static SPA)**: Simplest, lowest-cost persistent architecture for WebSockets without cross-origin CORS/cookie friction.
- **Deriving scoreboard from persisted balls**: Slightly more CPU per ball for long innings (negligible for 20-over T20 = ~120 balls), guaranteeing **zero score drift** on replay and reconnect.
- **GroqCloud-only AI adapter with free-tier optimization & deterministic fallback**: Reserves Groq calls for key moments (wickets, boundaries, innings summaries, Ask AI, secondary moderation), enforces local RPM throttling + `429` cooldown, and falls back transparently (`source: "fallback"`) when `GROQ_API_KEY` is absent.
