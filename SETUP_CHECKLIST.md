# Krikbuzz Live — Developer Setup Checklist

Complete these steps after obtaining your external credentials. Never commit `.env` or paste secrets into source files.

## 1. MongoDB Atlas (Mandatory for Production)
- [ ] Create a free/paid MongoDB Atlas cluster.
- [ ] Create a database user with read/write access to the `krikbuzz` database.
- [ ] Under **Network Access**, allow Render's outbound IPs (or `0.0.0.0/0` temporarily while configuring).
- [ ] Copy the SRV connection string and replace `<username>` and `<password>`:
  - Environment variable: `MONGODB_URI`
  - Example format: `mongodb+srv://<username>:<password>@<cluster>.mongodb.net/krikbuzz?retryWrites=true&w=majority`

## 2. JWT Secret (Mandatory for Production)
- [ ] Generate a random secret of at least 32 characters (e.g. `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
- [ ] Environment variable: `JWT_SECRET` (Render's `render.yaml` can auto-generate this via `generateValue: true`).

## 3. Admin Account Bootstrap (Mandatory for Admin Simulation)
- [ ] Choose your admin display name, email, and a strong password (≥8 characters):
  - `ADMIN_NAME` (e.g. `Match Admin`)
  - `ADMIN_EMAIL`
  - `ADMIN_PASSWORD`
- [ ] On startup, the backend automatically creates or updates this `admin` account using `bcryptjs`. Public signup always creates a `fan` account.

## 4. Google Gemini API Key (Optional — Enables Live LLM)
- [ ] Generate an API key in Google AI Studio.
- [ ] Environment variable: `GEMINI_API_KEY` (backend only — never add `VITE_` prefix).
- [ ] Optional model override: `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`).
- [ ] Leave `GEMINI_API_KEY` blank to run transparently in deterministic fallback mode (`source: "fallback"`).

## 5. Render Web Service Deployment
- [ ] Connect `https://github.com/Mohd-Abd-Khan/krikbuzz-live` to Render.
- [ ] Choose **Blueprint** (`render.yaml`) or create a **Docker Web Service** pointing to the repository root.
- [ ] Note: Render Free tier services sleep after inactivity; use the **Starter** plan (`plan: starter` in `render.yaml`) for continuous availability of the live `demo` match and WebSocket stream.
- [ ] Set the secret environment variables (`sync: false` in `render.yaml`):
  - `MONGODB_URI`
  - `ADMIN_EMAIL`
  - `ADMIN_PASSWORD`
  - `GEMINI_API_KEY` *(optional)*
- [ ] Verify `NODE_ENV=production` is set (ensures Atlas persistence is strictly enforced and in-memory fallback is disabled).
- [ ] Deploy and wait for health check `GET /api/health` → `{ "status": "ok" }`.

## 6. Post-Deploy Verification
- [ ] `GET https://<your-render-url>/api/health` returns `{ "status": "ok" }`.
- [ ] Frontend opens cleanly in an incognito browser window.
- [ ] Live `demo` match updates automatically every ~2.5s via `/ws`.
- [ ] Refreshing / disconnecting recovers missed balls with zero gaps or duplicates.
- [ ] Signup creates a `fan` account; admin login enables `POST /api/matches/demo/simulate`.
- [ ] Predictions lock once an over starts and score accurately after over completion.
- [ ] Chat enforces 5 msgs / 10s rate limit (`429`) and moderation block (`422`).
- [ ] Ask the Match answers from stored data only and refuses unsupported questions.
