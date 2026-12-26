# Krikbuzz Live — Architecture

## 1. System Architecture Diagram

```mermaid
flowchart LR
    Browser["React + TypeScript + Vite Client\n(PWA + Offline Cache)"]
    WS["Native WebSocket (/ws?matchId=<id>&since=<seq>)"]
    API["Express REST API (/api/*)"]
    Static["Static SPA Assets (/dist)"]

    subgraph NodeServer["Single Persistent Node.js Service"]
        App["Express App + Helmet + CORS + Zod"]
        Auth["JWT + bcrypt Auth / RBAC"]
        Sim["Demo Match Simulator\n(matchId='demo', 2.5s interval)"]
        Engine["Ball Engine + Atomic Counter\n(persist-before-broadcast)"]
        Scoring["Authoritative Scoring Engine"]
        Pred["Prediction Locker & Scorer\n(10 / 3 / 0 points)"]
        Mod["Chat Rate Limiter (5/10s)\n& AI Moderation"]
        Hub["Race-Safe WebSocket Hub\n(Buffer -> Replay -> Drain -> Live)"]
        AIQueue["Non-Blocking Commentary Queue\n(Bounded Concurrency)"]
        Ask["Grounded Ask the Match\n(Evidence JSON + Guardrails)"]
        Redis["Optional Redis Pub/Sub Bridge"]
    end

    DB[("MongoDB\n(Mongoose Models + Unique Indexes)")]
    LLM["AI Provider Adapter\n(Gemini / Groq / OpenRouter / Fallback)"]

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

    AIQueue --> LLM
    AIQueue --> DB
    AIQueue --> Hub

    Mod --> LLM
    Mod --> DB
    Mod --> Hub

    Ask --> DB
    Ask --> Scoring
    Ask --> LLM

    Hub <--> Redis
    WS <--> Hub
```

## 2. Component Responsibilities

| Component | Path | Responsibility |
| --- | --- | --- |
| Express App Factory | `server/src/app.ts` | Security headers, CORS, JSON parsing, API mounting, production static SPA serving |
| Entrypoint | `server/src/index.ts` | Connects MongoDB, bootstraps admin account, ensures `demo` match, attaches WS hub, starts simulator, graceful shutdown |
| Scoring Engine | `server/src/services/scoring.ts` | Pure, single source of truth deriving totals, wickets, legal balls, cricket overs notation (`10.3`), run rate, batter/bowler stats from persisted deliveries |
| Ball Engine | `server/src/services/ballEngine.ts` | Per-match mutex, atomic sequence counter, persists ball before broadcasting, handles innings transitions and demo cycle rollovers |
| Demo Simulator | `server/src/services/simulator.ts` | Idempotent continuous loop generating realistic deliveries every ~2.5s for `matchId='demo'` |
| WebSocket Hub | `server/src/services/wsHub.ts` | Exact `/ws` endpoint, match rooms, race-safe buffer-replay-drain protocol, ping/pong heartbeat, backpressure termination |
| Predictions | `server/src/services/predictions.ts` | Bucket validation (`0-5`, `6-10`, `11+`), lock enforcement once over starts, duplicate rejection, 10/3/0 scoring, leaderboard aggregation |
| AI Provider | `server/src/services/ai/provider.ts` | Timeout-protected adapter for Gemini, Groq, OpenRouter; transparent fallback reporting |
| AI Commentary | `server/src/services/ai/commentary.ts` | Bounded-concurrency async queue; never blocks live ball broadcast |
| Chat Moderation | `server/src/services/ai/moderation.ts` | Deterministic safety checks + optional LLM moderation; returns HTTP 422 on blocked content |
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
8. `commentaryQueue.enqueue(ball)` schedules one-line AI commentary asynchronously with bounded concurrency and timeout, persisting and broadcasting `{ type: "commentary", seq, text }` separately.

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
- All API keys, DB URIs, and JWT secrets live strictly on the backend.

## 8. Scaling to 100,000 Concurrent Fans

This repository runs reliably as a single persistent Node.js instance and includes an optional Redis Pub/Sub bridge (`REDIS_URL`). Scaling to **100,000 concurrent fans** would extend this architecture as follows:

1. **Horizontal WebSocket Gateways**: Run 10–20 stateless Node.js gateway pods behind an L4/L7 load balancer supporting WebSockets (5,000–10,000 idle/active sockets per pod with tuned OS file descriptors and keep-alive limits).
2. **Event Fan-Out Bus**: Decouple the single simulator/ingestion worker from WS gateways using Redis Pub/Sub (already integrated via `redisPubSub.ts`) or Kafka/NATS so every delivery is published once and fanned out across all pods.
3. **Edge Serialization**: Serialize the JSON payload once per broadcast cycle (already done in `broadcastLocal`) and disable `perMessageDeflate` to avoid per-client zlib CPU spikes.
4. **Replay Offload**: Serve historical catch-up (`since=:seq`) from a Redis sorted set (`ZRANGEBYSCORE`) for hot recent deliveries (last 300 balls) with MongoDB as the durable backing store, preventing reconnect storms ("thundering herd") from overwhelming MongoDB.
5. **Backpressure & Shedding**: Enforce per-socket `bufferedAmount` limits (implemented at 1 MB) and coalesce rapid scoreboard snapshots for slow mobile networks.
6. **AI Isolation**: Move AI commentary and moderation jobs to a dedicated worker pool consuming a durable queue so LLM latency spikes never affect gateway event loops.

## 9. Architectural Trade-Offs

- **Single service (REST + WS + Static SPA)**: Minimizes deployment complexity and avoids cross-origin cookie/CORS issues while keeping real-time WebSockets on a persistent host.
- **Deriving scoreboard from persisted balls**: Slightly more CPU per ball for long innings (mitigated cleanly for 20-over T20 = ~120 balls), in exchange for **zero score drift** and exact mathematical consistency on every replay and reconnect.
- **Deterministic fallback for AI**: Ensures the app stays 100% functional without leaking keys or crashing when no LLM key is provided, while explicitly flagging `source: 'fallback'` so it never impersonates a live LLM.
