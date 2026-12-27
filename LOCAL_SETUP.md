# CricFlux — local setup on Windows (VS Code, PowerShell, no Docker)

Everything runs as ordinary Node.js processes. You need PostgreSQL; Redis is optional.

## 1. Install the software

| Software | Version | Needed for | How |
|---|---|---|---|
| **Node.js** | 22 LTS (>= 20.12) | everything | <https://nodejs.org> (LTS installer), then `node -v` |
| **PostgreSQL** | 16 (14+ works) | database (required) | <https://www.postgresql.org/download/windows/> (EDB installer). Keep the defaults, remember the password you set for the `postgres` user, keep port **5432**. Pick the "Command Line Tools" component. |
| **VS Code** | latest | editing | <https://code.visualstudio.com>. Open the project and accept "Install recommended extensions". |
| Git | optional | version control | <https://git-scm.com> |
| Redis | optional | only the two-instance demo | see section 8 |
| Chromium (via Playwright) | optional | browser e2e tests | `npm run test:e2e:install` |

## 2. Open the project

```powershell
cd "C:\Users\HP\OneDrive\AVV\Sem_6\Competation 2026-2027\India AI Open\CricFlux"
code .
```

In VS Code open a terminal (**Terminal → New Terminal**, PowerShell).

**Enable the VS Code tasks and debug configs (one command).** The remote copy tool is not allowed to write into a `.vscode` folder, so the ready-made configuration ships as `vscode-config\`. Activate it once:

```powershell
Copy-Item -Recurse vscode-config .vscode
```

It gives you tasks (Terminal → Run Task), debugging for the API and a "Run everything" build task (Ctrl+Shift+B), plus recommended extensions. Skip this and everything below still works from the terminal.

> OneDrive tip: `node_modules` contains tens of thousands of files and OneDrive will try to sync them. If `npm install` is slow or throws `EPERM`, pause OneDrive sync while it runs, or move the project to a folder outside OneDrive (for example `C:\dev\CricFlux`).

## 3. Create the database

Use the SQL Shell (**psql**) from the Start menu, or PowerShell if `psql` is on your PATH (usually `C:\Program Files\PostgreSQL\16\bin`).

```powershell
psql -U postgres -h localhost -c "CREATE DATABASE cricflux;"
```

Enter the `postgres` password when asked. That is all: a dedicated user is optional. If you prefer one:

```powershell
psql -U postgres -h localhost -c "CREATE USER cricflux WITH PASSWORD 'choose-a-password';" -c "ALTER DATABASE cricflux OWNER TO cricflux;"
```

(the automated tests create a second database, `cricflux_test`, so give that user `CREATEDB`: `ALTER USER cricflux CREATEDB;`. With the `postgres` superuser nothing extra is needed).

## 4. Configure `.env`

```powershell
Copy-Item .env.example .env
notepad .env
```

Set at least:

```
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/cricflux?schema=public
JWT_SECRET=<any 16+ characters locally>
ADMIN_EMAIL=admin@cricflux.live
ADMIN_PASSWORD=<choose one: this is your admin login>
```

A password containing `@ # / :` must be URL-encoded (`@` → `%40`, `#` → `%23`, `/` → `%2F`, `:` → `%3A`). Leave `REDIS_URL=` empty. `.env` is git-ignored; never commit it.

Generate a strong secret if you like: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

## 5. Install, migrate, seed, check

```powershell
npm install                  # all workspaces, uses package-lock.json
npm run db:generate          # Prisma client
npm run db:migrate           # applies packages/database/prisma/migrations (never drops data)
npm run db:seed              # teams, 22 players, the "demo" match reference data, admin user (idempotent)
npm run doctor               # checks Node, .env, PostgreSQL (and Redis if set)
```

Shortcut for the first two: `npm run setup`. Seeding is safe to repeat. The API also seeds on every start.

**Verify the database.** In `psql` (`psql -U postgres -h localhost -d cricflux`):

```sql
SELECT count(*) FROM "Team";      -- 2
SELECT count(*) FROM "Player";    -- 22
SELECT id, title FROM "Match";    -- the permanent "demo" match
SELECT email, role FROM "User";   -- the admin account
```

**Verify deliveries are persisted** (after the API has been running a minute):

```sql
SELECT max(seq), count(*) FROM "Ball";
SELECT seq, "inningsNumber", "overNumber", "legalBallInOver", "totalRuns", "isWicket" FROM "Ball" ORDER BY seq DESC LIMIT 5;
```

`max(seq)` equals `count(*)` and grows by roughly one every 2.5 seconds. Stop and restart the API: the numbers continue from where they stopped (the simulator never reuses a `seq`).
Or open **Prisma Studio**: `npm run db:studio`.

## 6. Run the app

```powershell
npm run dev
```

| | URL |
|---|---|
| Frontend (open this) | <http://localhost:5173> |
| Backend API | <http://localhost:4000> (health: <http://localhost:4000/api/health>) |
| WebSocket | `ws://localhost:4000/ws?matchId=demo&since=0` |

`npm run dev` starts both with hot reload. You can also start them separately (`npm run dev:api`, `npm run dev:web`) or use VS Code: **Terminal → Run Build Task** (Ctrl+Shift+B) runs everything. **Run and Debug → "Debug API (Node + tsx)"** (after the `Copy-Item` step above) debugs the backend with breakpoints; **"API + Chrome"** adds the browser.
The simulator runs inside the API process and keeps playing when nobody is connected. `npm run dev:simulator` starts a simulator-only worker if you want it separate (it needs Redis to cooperate with another instance).

Admin: log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`, then open **Admin** in the menu. Everyone who signs up is a fan.

### Production-style run

```powershell
npm run build          # type-checks and builds apps/web/dist
npm run start          # API only (NODE_ENV=production needs a 32+ char JWT_SECRET)
npm run preview        # serves the built frontend on http://localhost:4173, proxying /api and /ws to :4000
```

## 7. Tests and checks

```powershell
npm test                      # 77 Vitest tests (unit + integration against PostgreSQL)
npm run typecheck             # shared, ai, api, web
npm run lint                  # ESLint (0 errors; 3 known warnings)
npm run build                 # production build of the frontend
npm run verify                # typecheck + lint + test

# Needs the app running (npm run dev in another terminal):
npm run test:e2e:install      # once: downloads Chromium for Playwright
npm run test:e2e              # 27 Playwright tests
npm run test:contract         # the 29-check mandatory API contract script
npm run loadtest              # 50 WebSocket clients for 60 s; writes docs/loadtest/*.json
```

**The unit/integration tests use a separate database.** They `TRUNCATE` tables, so they never touch `cricflux`: they use `cricflux_test` (derived automatically from your `DATABASE_URL`, created on first run), or `TEST_DATABASE_URL` if you set it (its name must end in `_test`). Your development data is not touched.

Options as environment variables: `CLIENTS=50 DURATION=90 npm run loadtest` is bash syntax. In PowerShell write:

```powershell
$env:DURATION = "90"; npm run loadtest; Remove-Item Env:DURATION
```

For the admin-burst variant keep `ADMIN_EMAIL`/`ADMIN_PASSWORD` in `.env` (the script reads them); to disable bursts, run `node scripts/run.mjs ADMIN_EMAIL= ADMIN_PASSWORD= -- npx tsx tests/load/ws-load-test.ts`.

## 8. AI provider (optional) and live verification

With no key the app works with deterministic text that is labelled "from match data". To use a real model, choose one provider and put its key in `.env` (backend only):

| Provider | Free key | `.env` |
|---|---|---|
| Gemini | <https://aistudio.google.com/apikey> | `AI_PROVIDER=gemini` `GEMINI_API_KEY=...` |
| Groq | <https://console.groq.com/keys> | `AI_PROVIDER=groq` `GROQ_API_KEY=...` |
| OpenRouter | <https://openrouter.ai/keys> | `AI_PROVIDER=openrouter` `OPENROUTER_API_KEY=...` |

Restart the API, then run:

```powershell
npm run ai:check
```

It makes one real request and prints `VERIFIED: provider=... latency=...` or the exact failure. Only after `VERIFIED` is live AI integration proven. The Admin page shows provider, request/failure counts and last error; commentary and answers carry a `source` of `LLM` or `FALLBACK`.

## 9. Redis and the two-instance demo (optional)

Needed only to demonstrate multiple backend instances. Single-instance development works without it.

**Option A: hosted Redis (easiest on Windows).** Create a free database at <https://upstash.com> or <https://redis.io/cloud>, copy its `rediss://default:PASSWORD@HOST:PORT` URL into `REDIS_URL` in `.env`.

**Option B: Redis inside WSL2.**

```powershell
wsl --install                    # once, then reboot (skip if you already have WSL)
wsl
```

then in the Ubuntu shell:

```bash
sudo apt update && sudo apt install -y redis-server
sudo service redis-server start
redis-cli ping                   # PONG
```

WSL2 forwards `localhost:6379` to Windows, so `REDIS_URL=redis://localhost:6379` works from PowerShell.

Then, in separate terminals:

```powershell
npm run dev:cluster              # api-1 on :4001 and api-2 on :4002, one shared PostgreSQL + Redis
npm run dev:web:cluster          # frontend on :5173, proxied to :4001
npm run loadtest:cluster         # 50 clients split across both instances
```

Open the Admin page to see which instance is the simulator leader. Stop that instance (Ctrl+C in `dev:cluster` stops both; to test failover close only one by ending its `node` process in Task Manager) and the other takes over within about 6 seconds with `seq` still gap-free. Empty `REDIS_URL` again to return to single-instance mode.

## 10. Troubleshooting

| Symptom | Fix |
|---|---|
| `npm run doctor` says PostgreSQL not reachable | Start the service: `Get-Service postgresql*` then `Start-Service postgresql-x64-16` (admin PowerShell), or Services → *postgresql-x64-16*. |
| `password authentication failed` | Wrong password or unencoded special characters in `DATABASE_URL`. |
| `P1001 Can't reach database server` | Wrong host/port in `DATABASE_URL`. |
| `Environment variable not found: DATABASE_URL` | Use the `npm run db:*` scripts (they load `.env`), not raw `prisma`. |
| `Invalid environment configuration` at API start | A required variable (`DATABASE_URL`, `JWT_SECRET` >= 16 chars) is missing or empty. |
| `EADDRINUSE :4000` / `:5173` | Another process holds the port: `Get-NetTCPConnection -LocalPort 4000` then `Stop-Process -Id <pid>` (only your own CricFlux process), or change `PORT`. |
| `EPERM` / slow `npm install` in OneDrive | Pause OneDrive sync or move the project out of OneDrive. |
| `npm run test:e2e` cannot find a browser | `npm run test:e2e:install`. |
| Scoreboard shows "Reconnecting…" | API is not running or the proxy target is wrong (`DEV_API_TARGET`). |
| Windows Firewall prompt for Node | Allow on private networks; localhost works regardless. |
