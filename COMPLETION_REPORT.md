# CricFlux — requirement-wise completion report

Status legend: **Done (verified)** = implemented and covered by a test or check that was actually run; **Done (not live-verified)** = implemented, but the live dependency (LLM provider, push service) was not available; **Not done**.

Last full verification: 2026-12-23, on the project as transferred to your folder, in a Linux container (Node 22, PostgreSQL 16, Redis 7, Chromium).
**It has not yet been run on your Windows laptop.** The Windows-specific changes (see below) were made carefully but can only be confirmed by you following [LOCAL_SETUP.md](LOCAL_SETUP.md).

## Evidence that was actually run

| Check | Result |
|---|---|
| `npm test` (Vitest, real PostgreSQL, separate `_test` database) | 7 files, **77 of 77 passed** (engine 23, auth/RBAC 12, match/scoreboard 6, predictions 6, chat 9, AI 14, WebSocket 7). One of several runs failed 1 test (`ai.test.ts`, required run rate); cause was a test expecting `11.0` where the app correctly answers `11`; the test was fixed and the suite then passed on repeated runs |
| Playwright e2e, Chromium, against the running stack (`npm run test:e2e`) | **27 of 27 passed** (60 s) |
| Mandatory API contract script (`npm run test:contract`, output in [`docs/contract-check.txt`](docs/contract-check.txt)) | **29 of 29 passed** |
| 50-client WebSocket load test, natural cadence, one instance | 50/50 connected; fan-out **p50 26 ms, p95 34 ms, p99 36 ms, max 37 ms**; 0 missing / 0 duplicate / 0 out-of-order; 10 reconnects and 10 late-join replays gap-free |
| Same test with admin bursts (clumped balls) | PASS; p50 35, p95 213, p99 238, max 245 ms |
| Same test across two instances + Redis (25 clients each) | PASS; p50 46, p95 144, p99 168, max 175 ms |
| Two instances: shared chat rate limit, simulator failover | 5 accepted then 429 across alternating instances; after killing the leader the other acquired the lease and `seq` stayed contiguous |
| `npm run typecheck` | 0 errors (shared, ai, api, web) |
| `npm run lint` | 0 errors, 3 `no-explicit-any` warnings in `packages/ai` |
| `npm run build` | succeeds, routes code-split |
| `npm run doctor`, `db:generate`, `db:migrate`, `db:seed` via the new `.env` loader | work; seed gives 2 teams, 22 players, the `demo` match, admin user |
| `npm run ai:check` without a key | prints `NOT VERIFIED` (correct: it does not pretend) |

Details: [`docs/loadtest/README.md`](docs/loadtest/README.md). The screenshots in [`docs/screenshots/`](docs/screenshots) are the genuine captures from the earlier verification; the UI was not changed in this pass.

**Not run:** any call to a real LLM provider (no API key), real push delivery, Lighthouse, a manual screen-reader pass, voice input, anything on Windows itself, Docker builds (not needed locally), hosted deployment (not done by request).

## Changes made in this pass (native Windows, no Docker)

* **Root scripts** now exist for every workflow and load `.env` through `scripts/run.mjs` (cross-platform, no `cross-env`): `setup`, `doctor`, `dev`, `dev:api`, `dev:web`, `dev:simulator`, `dev:cluster`, `dev:web:cluster`, `db:*`, `test`, `test:e2e`, `test:contract`, `loadtest`, `loadtest:cluster`, `ai:check`, `typecheck`, `lint`, `build`, `verify`. Previously `npm run db:migrate` failed unless `DATABASE_URL` was exported in the shell.
* **Windows bug fixed:** the test global setup built a path from `URL.pathname`, which yields `/C:/Users/...` on Windows and would have broken `npm test`. It now uses `fileURLToPath`.
* **Test database safety:** tests derive `<your db>_test` from `DATABASE_URL` (or use `TEST_DATABASE_URL`, which must end in `_test`) instead of a hard-coded `krik:krik` login. They can never truncate your development data.
* **`.env.example`** rewritten: required vs optional marked, PostgreSQL URL for a Windows install, `REDIS_URL` empty by default, every variable the code reads.
* **Secrets:** the working copy contained an `.env` and a generated VAPID private key in `apps/api/.data/`; neither was transferred, and `.gitignore` now excludes `.env*` and `apps/api/.data/`.
* **VS Code configuration** (tasks, debug configurations, settings, extension recommendations) is in `vscode-config/`, because the transfer tool refused to write into a `.vscode` folder. Run `Copy-Item -Recurse vscode-config .vscode` once. The task and launch files were written but not executed in VS Code. `.gitattributes` forces LF line endings.
* **Native two-instance demo** (`npm run dev:cluster`) replaces the Docker Compose path for G1.
* **`npm run ai:check`** makes one real provider call and reports `VERIFIED` or the failure.
* Frontend dev server binds to localhost only (no Windows Firewall prompt).
* One test fixed (above). No application logic was changed.
* Stack note: your brief says Fastify; the working backend is **Express 5** with `ws`. It was kept, per "do not migrate unnecessarily".

## Mandatory requirements (M1–M7)

| # | Requirement | Status | Notes / evidence |
|---|---|---|---|
| M1 | JWT auth, bcrypt, roles fan/admin; admin from env; signup never admin; normal users blocked from admin ops | **Done (verified)** | `auth.test.ts` (12) incl. role escalation and forged-token cases; contract script; e2e "forged admin claim rejected". Role re-read from DB per request. Auth endpoints rate-limited. No hash ever returned. |
| M2 | Simulator: ≤1 delivery / 3 s, gap-free seq across cycles, correct accounting, cycle restart | **Done (verified)** | 2.5 s default (max 3 s). 23 engine tests (extras, wickets, strike rotation, bowler limits, chases, all-out); a whole-match integration test; `balls` gap-free check (1034 contiguous seqs in contract run). |
| M3 | WebSocket hub: fan-out < 1 s, 50+ clients, heartbeat, reconnect with backoff, replay, dedupe, transactional outbox | **Done (verified)** | Load test (50 clients, p95 34 ms paced); `ws.test.ts` (replay order, no dupes, dead-connection cleanup); outbox + advisory lock; e2e offline → online catch-up. |
| M4 | Predictions + leaderboard: exact 10 / adjacent 3, one per user per innings per over per cycle, server lock, idempotent scoring, void unfinished overs | **Done (verified)** | `predictions.test.ts` (6) incl. lock, duplicate, idempotent scoring, void; e2e lock-and-duplicate flow; DB unique constraint. |
| M5 | Chat: persistent, rate limit (5 / 10 s, 429), moderation with local fallback (422) | **Done (verified)** | `chat.test.ts` (9); e2e two browsers see messages in real time; contract script (422, 429). AI moderation branch itself is tested with a mock LLM only. |
| M6 | AI: async commentary per ball, grounded Ask the Match, numeric validation, refusal, injection resistance | **Done (not live-verified)** | `ai.test.ts` (14, mocked LLM service). Deterministic path fully exercised end-to-end; contract script (`{answer}`, injection refused); e2e refusal. Real provider calls never made (no keys). |
| M7 | Premium responsive frontend; loading, empty, error states; accessibility | **Done (verified, partly manual)** | e2e at 360/390/768/1280/1920 (no overflow), keyboard skip link, reduced motion, no console errors, mobile nav; screenshots reviewed by eye. Contrast was designed for AA but not machine-audited; no screen-reader pass. |

## Good-to-have

| # | Requirement | Status | Notes |
|---|---|---|---|
| G1 | Two instances over Redis pub/sub, single elected simulator, shared rate limits, duplicate protection | **Done (verified)** | Re-run on 2026-12-23: `npm run dev:cluster` (ports 4001/4002, shared PostgreSQL + Redis, no Docker); cross-instance load test passed; shared rate limit and leader failover observed. Docker Compose/nginx files are optional and were never built. |
| G2 | Innings summary with exactly 3 grounded highlights | **Done (verified)** | Deterministic highlights from stored stats; exactly-three guard; LLM rephrase only if numbers validate (mocked-LLM test). Shown on Live and Scorecard. |

## Bonus

| Feature | Status | Notes |
|---|---|---|
| Wicket push notifications | **Done (not live-verified)** | VAPID keys from env (dev fallback file), subscribe/unsubscribe API, preference switch on Profile, service-worker `push` handler. No real push service delivery tested. |
| Installable PWA + offline scorecard | **Done (partly verified)** | Manifest, icons, service worker (app shell + public GET snapshots only; never authenticated responses). Offline banner + reconnect tested in Playwright using the browser's offline mode; install prompt and cached-scorecard-while-offline were not exercised in a production build. |
| Voice Ask the Match (+ optional TTS) | **Done (not tested)** | Web Speech API with editable transcript, mic and speaker toggles, hidden if unsupported. Not automatable headlessly; untested. |

## Extra deliverables requested

| Item | Where |
|---|---|
| System architecture + DB ER diagrams | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (Mermaid; also write path, replay, Ask grounding) |
| Desktop and mobile screenshots | [`docs/screenshots/`](docs/screenshots) |
| Actual 50-client load test report | [`docs/loadtest/README.md`](docs/loadtest/README.md) + JSON |
| Walkthrough: reconnect, hallucination control, 100k-fan scaling, 5-minute demo script | [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md) |
| Mandatory endpoints verified against the brief | [`docs/contract-check.txt`](docs/contract-check.txt), `tests/contract/verify-endpoints.mjs` |
| Final visual inspection | Screenshots reviewed; one real bug found and fixed (duplicate celebration overlay rendered on non-live pages) |
| Deployment guide (Vercel + Railway) | [`DEPLOYMENT.md`](DEPLOYMENT.md); **not deployed, by request** |

## Bugs found during verification and fixed

1. Celebration overlay was mounted twice (scoreboard and app shell) and flashed over unrelated pages.
2. Going offline did not trigger a reconnect until the 35 s watchdog fired; the client now closes the dead socket on `offline` and reconnects on `online`, and ignores stale socket events so a double connection cannot occur.
3. Sidebar log-out left the user on the profile page; it now returns home and clears cached private data.
4. The signup form accepted passwords the server rejects (no letter/number); client validation now matches the server.
5. Load-test harness re-dropped and re-reconnected clients on every loop iteration (found by reading the raw JSON); fixed to a one-shot drop/restore.
6. The scorecard API did not include innings highlights after refresh; it now does.

## Known gaps and risks

* **LLM provider integrations are unverified live.** Get a free key (see LOCAL_SETUP.md section 8) and run `npm run ai:check`; until it prints `VERIFIED` do not claim live AI. The real request formats for Gemini/Groq/OpenRouter may need small adjustments. Behaviour without keys is fully functional but "AI" lines are labelled "from match data".
* Live `ball` event is ~5.4 KB because it embeds the scoreboard; fine for 50 clients, wasteful at very large scale (see walkthrough).
* Load test is single-host; latency numbers exclude real-network effects.
* Some e2e assertions are intentionally loose (e.g. the live-update test only proves the page content changes within 20 s, and the offline test does not diff the ball list); the stronger guarantees come from the WebSocket integration tests and the load test.
* Dependency advisories listed in the README need major-version upgrades.
* No hosted deployment exists (deliberately). Production health checks and a production load test come after deployment (see `DEPLOYMENT.md` section 6).
* The Windows workflow is untested on real Windows. Most likely trouble spots: PostgreSQL password encoding in `DATABASE_URL`, OneDrive syncing `node_modules`, and the Windows Firewall (see LOCAL_SETUP.md section 10).
* The repeated Playwright run reads the live demo state; if the simulator is mid-transition a timing-based assertion could in principle flake (not seen in this run).
