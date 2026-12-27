# Deploying CricFlux (Vercel frontend + Railway backend)

**Status: prepared, NOT deployed (deliberately; deployment is a later step).** Local development does not use any of this or Docker; see [LOCAL_SETUP.md](LOCAL_SETUP.md). The authoring environment had no Railway or Vercel credentials and no Docker daemon, so nothing below has been run against the platforms. What *was* verified locally: a production-mode boot (`NODE_ENV=production`, CORS allow-list, strong-JWT guard) on a freshly created empty database using `prisma migrate deploy` then the app's idempotent seed; the same flow the container entrypoint performs. The checks in section 6 are the ones to run after you deploy.

Architecture on the platforms:

```
Browser ──https──> Vercel (static React app, SPA rewrites)
   │
   ├──https──> Railway "api" service  /api/*   (REST)
   └──wss────> Railway "api" service  /ws      (WebSocket)    ──> Railway Postgres + Railway Redis
```

Vercel cannot proxy WebSockets, so the browser talks to the Railway domain directly. That is why the frontend takes `VITE_API_URL` at build time and the backend whitelists the Vercel origin with `CORS_ORIGINS`.

## 1. Backend on Railway

1. Push the repository to GitHub.
2. Railway → **New Project → Deploy from GitHub repo**. Railway reads [`railway.json`](railway.json) and builds the root [`Dockerfile`](Dockerfile) (health check `/api/health`, restart policy `ALWAYS`).
3. Add **PostgreSQL** and **Redis** from *New → Database*. In the `api` service variables, reference them:
   * `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   * `REDIS_URL` = `${{Redis.REDIS_URL}}`
4. Set the remaining variables (all backend-only):

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `JWT_SECRET` | a random string ≥ 32 chars, e.g. `openssl rand -base64 48` |
   | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | your admin login (seeded at start-up; never commit) |
   | `CORS_ORIGINS` | your Vercel origin(s), comma-separated, e.g. `https://cricflux.vercel.app` |
   | `FRONTEND_URL` | same Vercel URL |
   | `AI_PROVIDER` + one of `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` | optional; without a key the deterministic fallbacks run |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | optional, for wicket push (`npx web-push generate-vapid-keys`) |

   `PORT` is injected by Railway and read by the app. Do not set `ROLE` unless splitting services (default `all` runs HTTP, WebSocket, simulator and AI workers together).
5. **Settings → Networking → Generate domain** (HTTPS and WSS are terminated by Railway).
6. Keep it **always on**: use a plan/service setting that does not sleep (do not enable "serverless / app sleeping"), since the simulator must run with zero users connected. The simulator starts at boot and loops forever; match `demo` and its history persist in Postgres across restarts.
7. Migrations run automatically on every deploy (`prisma migrate deploy` in the entrypoint). The reference data and admin user are seeded idempotently by the app.

Optional later: run a second replica (`numReplicas: 2`) because Redis is already provisioned; one instance is elected simulator leader and the other takes over on failure. Use `SKIP_MIGRATIONS=true` on the extra replica only if you see migration contention.

## 2. Frontend on Vercel

1. Vercel → **Add New Project** → import the same repository. Keep the **Root Directory at the repository root** (the app is an npm workspace); [`vercel.json`](vercel.json) sets the build command, output directory `apps/web/dist`, SPA rewrites and cache headers.
2. Environment variable (Production and Preview): `VITE_API_URL` = `https://<your-railway-domain>` (no trailing slash, no `/api`).
3. Deploy. The app derives the WebSocket URL from `VITE_API_URL` (`https://…` becomes `wss://…`).
4. Put the resulting Vercel URL into Railway's `CORS_ORIGINS` and `FRONTEND_URL`, then redeploy the backend. Preview deployments get their own URLs: add them to `CORS_ORIGINS` if you need them.

Never put API keys in Vercel variables: only `VITE_API_URL` belongs there (anything prefixed `VITE_` is public in the bundle).

## 3. How evaluators connect

Give evaluators two URLs:

* **App:** the Vercel URL (public, no login needed to watch; sign up to predict/chat).
* **API/WebSocket:** the Railway URL, for example
  * `GET https://<railway-domain>/api/health` → `{"status":"ok"}`
  * `GET https://<railway-domain>/api/matches` → includes `demo`
  * `GET https://<railway-domain>/api/matches/demo/balls?since=0`
  * `wss://<railway-domain>/ws?matchId=demo&since=0`
  * Load test: `API=https://<railway-domain> CLIENTS=50 DURATION=90 npm run loadtest`

The permanent public match ID is `demo`.

## 4. Optional: all-in-one Docker host (no Vercel/Railway)

`docker compose up --build` serves the SPA, REST and WebSocket from one origin (`http://localhost:8080`) behind nginx with two API instances. Leave `VITE_API_URL` empty in that mode. For a public VM put a TLS terminator (Caddy/Traefik/Cloudflare) in front, and set `CORS_ORIGINS` to the public origin.

## 5. Security checklist

* All secrets are environment variables; `.env` is git-ignored; `.env.example` has no real values.
* The API refuses to boot in production with a short or "change-me" `JWT_SECRET`.
* CORS is an explicit allow-list in production (verified: an unlisted origin receives no `Access-Control-Allow-Origin`).
* AI keys and admin credentials exist only in the backend environment.
* Role is re-read from the database per request; admin endpoints return 403 to fans and 401 to anonymous callers.
* Request bodies are capped at 16 KB; auth, ask and prediction endpoints are rate-limited (shared via Redis when configured).

## 6. Post-deploy verification (run these; none were run on live infrastructure)

```bash
API=https://<railway-domain>
curl -s $API/api/health                      # {"status":"ok"}
curl -s $API/api/health/ready                # db + redis reachable
curl -s $API/api/matches | head -c 300       # contains "demo"
curl -s "$API/api/matches/demo/balls?since=0" | head -c 200
curl -s -H "Origin: https://not-allowed.example" -I $API/api/health | grep -i access-control   # expect no output
# simulator running with no users: seq must advance between two calls ~10 s apart
curl -s $API/api/matches/demo | grep -o '"lastSeq":[0-9]*'; sleep 10; curl -s $API/api/matches/demo | grep -o '"lastSeq":[0-9]*'
# 50-client WebSocket test against production
API=$API CLIENTS=50 DURATION=90 npm run loadtest
```

Then in the browser: open the Vercel URL, confirm the badge turns **Live**, sign up, lock a prediction, and check the admin console shows the leader and (if configured) your AI provider.

## 7. Rollback and operations

* Railway keeps previous deployments: redeploy the last good one if a release misbehaves. Migrations are forward-only; take a Postgres backup before schema changes.
* Logs are structured JSON (pino) with the instance id; `GET /api/admin/overview` (admin) shows simulator leadership, fan-out latency, AI health and moderation counts.
