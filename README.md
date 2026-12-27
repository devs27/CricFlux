<div align="center">

<img src="apps/web/public/icon-192.png" alt="CricFlux logo" width="84" height="84" />

# CricFlux

**AI-powered real-time cricket match centre — ball-by-ball WebSocket streaming, live over predictions, moderated fan chat, and fact-grounded AI.**

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.12-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.base.json)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=060b18)](apps/web/package.json)
[![Express](https://img.shields.io/badge/Express-5-000000?style=flat-square&logo=express&logoColor=white)](apps/api/package.json)
[![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?style=flat-square&logo=prisma&logoColor=white)](packages/database/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)](packages/database/prisma/schema.prisma)
[![Redis](https://img.shields.io/badge/Redis-Multi--Instance-DC382D?style=flat-square&logo=redis&logoColor=white)](apps/api/src/core/redis.ts)
[![Vitest](https://img.shields.io/badge/Vitest-77%2F77%20passed-6E9F18?style=flat-square&logo=vitest&logoColor=white)](COMPLETION_REPORT.md)
[![Playwright](https://img.shields.io/badge/Playwright-27%2F27%20passed-2EAD33?style=flat-square&logo=playwright&logoColor=white)](tests/e2e/app.spec.ts)
[![API Contract](https://img.shields.io/badge/Contract-29%2F29%20passed-19d98b?style=flat-square)](docs/contract-check.txt)

[Features](#features) · [Screenshots](#screenshots) · [Architecture](#architecture--correctness) · [Benchmarks](#verified-performance--tests) · [Quick Start](#quick-start-windows-vs-code-no-docker) · [API & WebSocket](#rest-api) · [Docs](#documentation)

<br />

<img src="docs/screenshots/desktop-landing.png" alt="CricFlux Landing Page" width="900" />

</div>

> [!NOTE]
> **Everything on screen is simulated.** CricFlux runs an always-live **India vs Australia** T20 match centre where a continuous simulator plays full matches on a loop. All player names (`Aarav Menon`, `Blake Sinclair`, etc.), deliveries, and scores are synthetically generated; the permanent match ID is `demo`, and every view labels it **Simulated match**.

---

## Why CricFlux?

- **Sub-40 ms real-time fan-out & zero-gap replay:** Each delivery receives a strictly monotonic, gap-free `seq` under a PostgreSQL transaction advisory lock (`TICK_LOCK`) alongside a transactional `OutboxEvent`. Reconnecting clients send `?since=<lastSeq>` while the WebSocket hub buffers live events before reading history, guaranteeing zero dropped, duplicated, or out-of-order balls.
- **Hallucination-proof AI layer:** Ball commentary, *Ask the Match*, innings highlights, and chat moderation treat PostgreSQL as the sole source of truth. Optional LLMs (**Gemini**, **Groq**, or **OpenRouter**) may only classify into closed intents or rephrase verified facts; any reply containing an ungrounded number or failing validation falls back automatically to deterministic match-data text.
- **Scales out cleanly without mandatory infrastructure:** Runs in single-instance mode with `REDIS_URL` empty (in-process pub/sub and rate limits) or horizontally across multiple API instances (`npm run dev:cluster`) with Redis pub/sub, lease-elected simulator failover, and shared sliding-window rate limits.
- **Production-minded web experience:** Installable PWA with offline public scorecard snapshots, responsive layouts from `360 px` to `1920 px`, keyboard navigation, reduced-motion support, optional Web Push wicket alerts (VAPID), and Web Speech voice input/output in *Ask the Match*.

---

## Screenshots

Selected captures from [`docs/screenshots/`](docs/screenshots) (full `1440×900` desktop and `390×844` mobile suite of every route):

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/desktop-live.png" alt="Live Match Centre" /><br />
      <sub><strong>Live Match Centre</strong> — real-time scoreboard, wicket overlay, pitch shot map, AI commentary &amp; over prediction</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/desktop-scorecard.png" alt="Scorecard" /><br />
      <sub><strong>Scorecard &amp; Stats</strong> — batting, bowling, extras, fall of wickets, partnerships &amp; Recharts visuals</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/desktop-predict.png" alt="Over Predictions" /><br />
      <sub><strong>Over Predictions</strong> — bucket voting (<code>0-5</code> / <code>6-10</code> / <code>11+</code>), server-side lock &amp; streak tracker</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/desktop-ask.png" alt="Ask the Match" /><br />
      <sub><strong>Ask the Match</strong> — fact-grounded Q&amp;A with prompt-injection refusal &amp; voice controls</sub>
    </td>
  </tr>
  <tr>
    <td width="65%" align="center">
      <img src="docs/screenshots/desktop-profile.png" alt="Fan Profile and Achievements" /><br />
      <sub><strong>Profile &amp; Achievements</strong> — accuracy metrics, badges &amp; Web Push wicket alert toggle</sub>
    </td>
    <td width="35%" align="center">
      <img src="docs/screenshots/mobile-live.png" alt="Mobile Live Match View" width="240" /><br />
      <sub><strong>Mobile View (390×844)</strong> — bottom navigation &amp; responsive scoreboard</sub>
    </td>
  </tr>
</table>

---

## Tech stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript 5.7, Vite 6, Tailwind CSS v4, Radix UI / shadcn-style primitives, Framer Motion, Lucide Icons, Recharts, TanStack Query & Virtual, Zustand, React Router 6, PWA Service Worker |
| **Backend** | Node.js (≥ 20.12 / tested on Node 22), Express 5 *(kept from the working implementation instead of Fastify)*, `ws`, Zod, JWT, bcryptjs, Helmet, Pino, `web-push` |
| **Data & Scaling** | Prisma 6, PostgreSQL 16 (source of truth + advisory locks + transactional outbox), Redis 7 (`ioredis` pub/sub, leader lease, shared rate limits, optional locally) |
| **AI Layer** | Provider-agnostic client in `packages/ai` supporting Gemini, Groq, and OpenRouter (backend-only keys) with deterministic fallbacks for every feature |
| **Quality & Tests** | Vitest (77 unit + integration tests), Playwright (27 E2E tests), 29-check API contract runner, 50-client WebSocket load & correctness harness, ESLint, Prettier |

---

## Features

| Area | What you get |
|---|---|
| **M1 · Auth & RBAC** | Signup/login with bcrypt + JWT (`fan` / `admin`). Signup always creates a `fan` (any `role` field in the body is ignored); the admin account is seeded from env. Roles are re-read from PostgreSQL on every request so forged tokens or edited `localStorage` cannot escalate privileges. |
| **M2 · Cricket Simulator** | Configurable cadence ≤ 3 s (default `2.5 s`), wides/no-balls/byes/leg-byes, free hits, five wicket types, strike rotation, bowler over limits, target chase logic, and 20-over / all-out / target endings. Gap-free `seq` across match cycles with automatic restart. |
| **M3 · Realtime Hub** | WebSocket fan-out in tens of milliseconds, 15 s ping/pong heartbeat, slow-consumer termination (2 MB buffer cap), `?since=` replay, transactional outbox, and Redis pub/sub across instances. Browser client reconnects with exponential backoff (`0.5 s → 15 s` + jitter) and de-duplicates by `seq`. |
| **M4 · Over Predictions** | Predict runs in the upcoming over (`0-5`, `6-10`, `11+`): exact = `10 pts`, adjacent = `3 pts`. Enforced one prediction per user per innings per over per cycle, server-side lock at the first delivery, idempotent scoring, automatic voiding of unfinished overs, streaks, and live leaderboard with rank movement. |
| **M5 · Moderated Chat** | Persistent match chat with XSS sanitization, shared rate limiting (`5` attempts / `10 s` per user → `429` with `Retry-After`), and AI moderation backed by a local lexical + leetspeak filter (`422` for abuse). |
| **M6 · Grounded AI** | Asynchronous ball-by-ball commentary (never blocks scoring), grounded *Ask the Match*, numeric validation of LLM output against database facts, refusal of unsupported questions, and prompt-injection defense. |
| **M7 · Frontend & PWA** | Landing, auth, live match centre, scorecard + Recharts analytics, predictions, podium leaderboard, live chat, Ask AI, profile/achievements, and admin console. Loading/empty/error states, keyboard skip-link, `prefers-reduced-motion`, and `360 px → 1920 px` responsive design. |
| **G1 · Multi-Instance** | Stateless API servers coordinated via Redis pub/sub, single Redis-elected simulator leader (`SET NX PX` lease) with automatic failover, shared rate limits, and a native two-instance launcher (`npm run dev:cluster`). |
| **G2 · Innings Summary** | Exactly three highlights per completed innings computed from stored stats and optionally rephrased by an LLM only if all numbers pass validation. |
| **Bonus Capabilities** | VAPID Web Push alerts on wickets, installable PWA with offline public scorecard caching (never caches authenticated data), and Web Speech voice input + optional spoken answers in *Ask the Match*. |

---

## Architecture & correctness

```mermaid
flowchart LR
  subgraph Clients
    B1[Browser / PWA]:::c
    B2[Browser / PWA]:::c
  end

  subgraph Edge
    V[Vercel Static SPA]
    LB[nginx / Load Balancer<br/>HTTP + WebSocket]
  end

  subgraph Backend["Backend Instances (stateless)"]
    A1["API-1<br/>REST · WS Hub · Outbox · AI Workers"]
    A2["API-2<br/>REST · WS Hub · Outbox · AI Workers"]
    SIM(["Simulator Leader<br/>Redis lease-elected"])
  end

  PG[(PostgreSQL<br/>Source of Truth & Outbox)]
  R[(Redis<br/>Pub/Sub · Lease · Rate Limits)]
  LLM[[Gemini / Groq / OpenRouter<br/>Optional · Backend Only]]

  B1 & B2 --> V
  B1 & B2 -- "REST + wss://" --> LB
  LB --> A1 & A2
  A1 & A2 --> PG
  A1 & A2 <--> R
  SIM -. "runs inside" .- A1
  A1 & A2 -- "async, number-validated" --> LLM
  classDef c fill:#10223f,stroke:#2f7bff,color:#fff;
```

- **Transactional outbox & atomic sequence assignment:** Each delivery increments `MAX(seq) + 1` under `TICK_LOCK`, updates scoreboard/stats, scores finished overs, and inserts an `OutboxEvent` in one ACID transaction — preventing lost broadcasts on crash.
- **Buffer-before-query replay:** When `/ws?matchId=demo&since=N` connects, the hub registers the client in `BUFFERING` mode before reading historical balls from Postgres, replays `seq > N`, drains buffered live events without gaps, and switches synchronously to `LIVE`.
- **Fallback REST repair:** If the client ever detects a sequence gap, it automatically reconciles via `GET /api/matches/demo/balls?since=<lastSeq>`.

Deep dives: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (write path, replay sequence, Ask grounding, DB ER diagram) and [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md) (100k-fan scaling analysis & 5-minute demo script).

---

## Verified performance & tests

Latest verification run on 2026-12-23 in a Linux container (Node 22, PostgreSQL 16, Redis 7, Chromium) — see [`COMPLETION_REPORT.md`](COMPLETION_REPORT.md) and [`docs/loadtest/README.md`](docs/loadtest/README.md) for raw JSON artifacts:

| Check | Scope | Result |
|---|---|---|
| **Vitest suite** (`npm test`) | 7 test files (engine, auth/RBAC, match, predictions, chat, AI, WS) against `_test` DB | **77 / 77 passed** |
| **Playwright E2E** (`npm run test:e2e`) | Real Chromium across `360` / `390` / `768` / `1280` / `1920` px viewports | **27 / 27 passed** |
| **API contract** (`npm run test:contract`) | Auth, RBAC escalation, unpaginated replay, predictions, chat `422`/`429`, Ask injection | **29 / 29 passed** ([log](docs/contract-check.txt)) |
| **WS load test (paced)** | 50 clients + 10 reconnects + 10 late joiners, 2.5 s cadence, 1 instance | **p50 26 ms · p95 34 ms · p99 36 ms · max 37 ms** · 0 missing/dup/gap |
| **WS load test (bursts)** | 50 clients + admin forced-tick clumps, 1 instance | **p50 35 ms · p95 213 ms · p99 238 ms · max 245 ms** · 0 missing/dup/gap |
| **WS load test (cluster)** | 50 clients split across 2 API instances + Redis (25 each) | **p50 46 ms · p95 144 ms · p99 168 ms · max 175 ms** · 0 missing/dup/gap |
| **Typecheck & Lint** | `shared`, `ai`, `api`, `web` workspaces | **0 errors** (3 `no-explicit-any` warnings in `packages/ai`) |

---

## Quick start (Windows, VS Code, no Docker)

Full setup guide with PostgreSQL installation, troubleshooting, and the two-instance Redis demo: **[`LOCAL_SETUP.md`](LOCAL_SETUP.md)**.

### 1. Prerequisites & setup

With **Node.js `>= 20.12`** and **PostgreSQL 14+** running locally:

```powershell
psql -U postgres -h localhost -c "CREATE DATABASE cricflux;"
Copy-Item .env.example .env       # set DATABASE_URL, JWT_SECRET, ADMIN_PASSWORD (+ optional AI key)
npm install
npm run db:generate
npm run db:migrate                # prisma migrate deploy (never drops data)
npm run db:seed                   # teams, 22 players, demo match, admin account (idempotent)
npm run doctor                    # verifies Node, .env, PostgreSQL, and optional Redis
npm run dev                       # API on :4000, Web on :5173
```

Open **<http://localhost:5173>** in your browser.

- **No AI key required:** Leave AI keys empty and everything works with verified deterministic commentary, summaries, moderation, and *Ask the Match* responses (labeled `"from match data"` vs `"AI-written"`).
- **Optional Redis & two-instance mode:** Leave `REDIS_URL=` blank for single-instance mode. With Redis running (`LOCAL_SETUP.md` section 9), launch a 2-instance local cluster via `npm run dev:cluster`, `npm run dev:web:cluster`, and `npm run loadtest:cluster`.
- **Optional VS Code config:** Run `Copy-Item -Recurse vscode-config .vscode` once to enable ready-made tasks (`Ctrl+Shift+B`), API/Chrome launch configs, and workspace settings.

> **Docker note:** [`Dockerfile`](Dockerfile), [`docker-compose.yml`](docker-compose.yml), and [`infrastructure/`](infrastructure) are included only for optional containerized deployment. They are not required for local development and images have not been built locally.

### 2. Run checks & tests

```powershell
npm test                         # 77 Vitest unit + integration tests (auto-creates "<db>_test")
npm run verify                   # typecheck + eslint + vitest
npm run build                    # production Vite bundle (apps/web/dist)

# Against a running stack (npm run dev in another terminal):
npm run test:e2e:install         # install Chromium once
npm run test:e2e                 # 27 Playwright E2E tests
npm run test:contract            # 29 mandatory API contract checks
npm run loadtest                 # 50-client WebSocket load test (writes docs/loadtest/*.json)
npm run ai:check                 # sends ONE live call to the configured AI provider
```

> Set `CHROMIUM_PATH` if Playwright cannot download Chromium and you already have a local binary. Run `node tests/e2e/capture.mjs` to regenerate screenshots.

---

## REST API

All responses are JSON. Errors use `{ "error": { "code", "message", "details?" } }`. Pass `Authorization: Bearer <jwt>` where auth is required.

| Method & path | Auth | Notes |
|---|---|---|
| `GET /api/health` | – | `{ "status": "ok" }`. `GET /api/health/ready` checks PostgreSQL & Redis. |
| `POST /api/auth/signup` | – | `{ email, password, name }` → `201 { token, user }`; duplicate `409`; password ≥ 8 chars with letter + number. |
| `POST /api/auth/login` | – | `{ email, password }` → `200 { token, user }`; invalid credentials `401`. |
| `GET /api/matches` | – | `{ matches: [...] }`, always includes `demo`. |
| `GET /api/matches/:id` | – | Match metadata + live scoreboard. |
| `GET /api/matches/:id/balls?since=N` | – | `{ balls: [...] }`: every ball with `seq > N`, ascending, unpaginated. |
| `GET /api/matches/:id/scorecard?cycle=` | – | Batting, bowling, extras, fall of wickets, partnerships, and innings highlights. |
| `GET /api/matches/:id/stats` | – | Chart series (runs per over, progression, run-rate comparison, partnerships). |
| `GET /api/matches/:id/commentary?limit=` | – | Stored ball commentary ordered with its ball. |
| `GET /api/matches/:id/predictions/upcoming` | optional | Next open over, estimated start time, and your prediction if locked. |
| `POST /api/matches/:id/predictions` | `fan` | `{ innings, over, bucket }` → `201`; `409 PREDICTION_LOCKED` / `DUPLICATE_PREDICTION`. |
| `GET /api/matches/:id/predictions/me` | `fan` | Your prediction history and accuracy stats. |
| `GET /api/matches/:id/leaderboard` | optional | `{ leaderboard, rows, you, updatedAt }`. |
| `GET /api/matches/:id/chat` / `POST …/chat` | `POST: fan` | `{ text }`; `422` abusive, `429` rate-limited (with `Retry-After`). |
| `POST /api/matches/:id/ask` | optional | `{ question }` → `{ "answer": "..." }`. Append `?detail=1` for intent, source, and supporting facts. |
| `POST /api/matches/:id/simulate` | **`admin`** | `{ action: tick\|pause\|resume\|restart_cycle\|finish_over, count? }`; fan `403`, anonymous `401`. |
| `GET /api/admin/overview` | **`admin`** | Simulator leadership, realtime hub, AI health, moderation, and infra metrics. |
| `GET /api/users/me` · `PATCH /api/users/me` | `fan` | Fan profile, achievements, and wicket-push preference. |
| `GET /api/push/key` · `POST /api/push/subscribe` · `POST /api/push/unsubscribe` | `subscribe: fan` | Web Push (VAPID) subscription management. |

### WebSocket protocol — `ws(s)://<host>/ws?matchId=demo&since=<lastSeq>[&token=<jwt>]`

**Server → client** (every message includes `type`; ball events include `seq` and `matchId`):

| `type` | Meaning |
|---|---|
| `hello` | Connection handshake: `instance`, `lastSeq`, `replaying`, `serverTime`, and current scoreboard. |
| `ball` | `{ type: "ball", seq, matchId, cycleId, ts, ball: {...}, scoreboard?, replay? }`. `replay: true` for history. |
| `replay_done` | Marks replay completion: `from`, `to`, `count`, and a fresh scoreboard. |
| `commentary` | `{ seq, text, source: "LLM"\|"FALLBACK" }` for a ball (delivered asynchronously). |
| `innings_summary` | Three validated highlights for a completed innings. |
| `cycle` | Match cycle started or completed. |
| `chat` | Newly posted fan chat message. |
| `leaderboard` | Leaderboard updated; triggers client refetch. |
| `prediction_result` | Sent when authenticated with `token`: your locked over prediction was scored. |
| `pong` / `error` | Heartbeat reply or protocol error. |

**Client → server:** `{ "type": "ping" }` and `{ "type": "subscribe", "matchId": "demo", "since": N }`. The server sends pings every `15 s` and terminates dead or slow consumers.

---

## Configuration

See [`.env.example`](.env.example) for the full documented template. Key variables:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | **[Required]** PostgreSQL connection string. |
| `REDIS_URL` | Optional locally (single-instance mode); required for multi-instance pub/sub & leader election. |
| `JWT_SECRET` | **[Required]** Secret key (the API refuses to start in production with weak/default values). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seeds the `admin` user at startup. Never committed. |
| `TEST_DATABASE_URL` | Optional test DB URL (must end in `_test`; defaults to `<db>_test` from `DATABASE_URL`). |
| `ROLE` | `all` (default: HTTP/WS + simulator), `api` (HTTP/WS only), or `simulator` (leader candidate only). |
| `SIMULATOR_INTERVAL_MS` | Delivery cadence in ms (default `2500`; stays `≤ 3000`). |
| `AI_PROVIDER`, `AI_MODEL` | `gemini` \| `groq` \| `openrouter` \| `none` and optional model override. |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | Backend-only AI provider keys (never exposed to the client). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional Web Push keys (auto-generates git-ignored dev keys in `apps/api/.data/`). |
| `CORS_ORIGINS`, `FRONTEND_URL`, `VITE_API_URL` | Allowed browser origins on the backend and build-time backend URL for Vercel frontend builds. |

---

## Project layout

```text
CricFlux/
├── apps/
│   ├── api/            Express 5 API, WebSocket hub, simulator engine, AI workers
│   └── web/            React 18 + Vite 6 frontend, Recharts, Tailwind v4, PWA service worker
├── packages/
│   ├── shared/         TypeScript types, Zod schemas, cricket scoring & formatting helpers
│   ├── database/       Prisma schema, migrations, and idempotent seed script
│   └── ai/             Provider-agnostic LLM client (timeouts, retries, caching, concurrency cap)
├── tests/
│   ├── e2e/            Playwright E2E specs + screenshot capture script
│   ├── contract/       29-check REST/WS contract verifier
│   └── load/           50-client WebSocket load & gap-free correctness test
├── scripts/            Cross-platform runners (.env loader, doctor, cluster launcher, AI check)
├── vscode-config/      VS Code tasks, launch configs, settings, and extensions template
├── docs/               Architecture diagrams, walkthrough, contract log, load-test JSONs, screenshots
└── infrastructure/     nginx load-balancer configs and container entrypoint
```

---

## Documentation

| Document | Contents |
|---|---|
| [`LOCAL_SETUP.md`](LOCAL_SETUP.md) | Windows / PowerShell setup, PostgreSQL setup, VS Code config, troubleshooting, and two-instance cluster guide |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System diagram, ball write-path sequence, reconnect/replay diagram, Ask grounding flowchart, DB ER diagram |
| [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md) | Reconnect mechanics, hallucination prevention, 100k-fan scaling analysis, and 5-minute live demo script |
| [`COMPLETION_REPORT.md`](COMPLETION_REPORT.md) | Requirement-by-requirement verification matrix (M1–M7, G1–G2, Bonus), bug fixes, and test evidence |
| [`DEPLOYMENT.md`](DEPLOYMENT.md) | Vercel (frontend) + Railway (API + Postgres + Redis) deployment blueprint and post-deploy checks |
| [`docs/loadtest/README.md`](docs/loadtest/README.md) | Detailed 50-client single-instance, burst, and cross-instance load-test metrics & JSON logs |

---

## Known limitations

- **AI providers have not been exercised live** (no API key was available during verification). Run `npm run ai:check` with your key; until it prints `VERIFIED`, live provider calls remain unverified. All commentary, *Ask the Match*, moderation, and summary pipelines are verified against a mocked LLM service, while deterministic fallback paths run whenever no key is configured.
- **Hosted deployment & Docker builds have not been run** (kept out of the local workflow; see [`DEPLOYMENT.md`](DEPLOYMENT.md)).
- **Load-test scope:** Benchmarks reflect 50 concurrent WebSocket clients on a single host sharing a clock; scaling to 100k concurrent fans is discussed as design guidance in [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md), not measured.
- **Web Push & Voice:** Push delivery requires HTTPS + a supporting browser (not live-tested against a push service), and voice input uses the Web Speech API (Chromium-based browsers; text input always works).
- **Dependency advisories:** `npm audit --omit=dev` flags advisories in `zod@3`, `react-router@6`, and Prisma transitive packages (`effect` / `deepmerge-ts`) whose fixes require major version upgrades. Request bodies are capped at `16 KB`.
- **Match scope:** The pitch view plots simulator-generated shot directions (no fielder model), and only the single continuous `demo` match is active.
