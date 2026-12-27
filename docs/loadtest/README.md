# WebSocket load-test results

Produced by `npm run loadtest` (`tests/load/ws-load-test.ts`) on 2026-12-23 against the transferred project: API, PostgreSQL 16 and Redis 7 on one Linux container; the test client runs on the same machine, so client and server share a clock and latency (= client receive time minus server commit timestamp) is exact for this setup. Raw JSON is next to this file. These are the numbers from that run; they are not estimates.

| Run | Clients | Duration | Connected | Latency p50 / p95 / p99 / max | Missing | Duplicates received | Gaps | Out-of-order | Result |
|---|---|---|---|---|---|---|---|---|---|
| [`paced-no-admin-bursts`](paced-no-admin-bursts-50clients.json): natural 2.5 s cadence, one instance | 50 (+10 late joiners) | 75 s | 50/50 | **26 / 34 / 36 / 37 ms** | 0 | 0 | 0 | 0 | PASS |
| [`single-instance`](single-instance-50clients.json): plus admin bursts (extra forced ticks, balls arrive in clumps) | 50 (+10) | 75 s | 50/50 | 35 / 213 / 238 / 245 ms | 0 | 0 | 0 | 0 | PASS |
| [`cross-instance`](cross-instance-50clients.json): two API instances + Redis, 25 clients on each | 50 (+10) | 60 s | 50/50 | 46 / 144 / 168 / 175 ms (each instance: p95 140 and 144) | 0 | 0 | 0 | 0 | PASS |

All three are far inside the 1-second requirement. Each run also: dropped 10 clients mid-run, produced balls while they were offline, reconnected them with `?since=<lastSeq>` (all 10 caught up with no gap: 80, 160 and 150 balls replayed in total), then connected 10 late joiners with an old `since` while balls were being generated (0 missing, 0 gaps), and checked that the server-side `seq` list is contiguous.

Notes for interpretation

* The burst runs deliberately push many balls within milliseconds, so their percentiles measure clumped delivery, not the normal 2.5 s cadence. The first row is the representative number.
* "Duplicates received" counts events the client had to drop by `seq`. Zero means the server never sent the same ball twice (the protocol permits it; clients are built to dedupe).
* This proves 50 concurrent clients on a single machine. It does **not** prove 100k.

## Other multi-instance checks (2026-12-23, same two instances + Redis)

* **Shared chat rate limit:** one user posted seven messages alternating between :4001 and :4002: five were accepted (201), the sixth and seventh were rejected with 429. The limit is therefore shared across instances.
* **Leader failover:** api-2 held the simulator lease. It was killed; api-1 logged `simulator leadership acquired` and `GET /balls?since=0` stayed contiguous (seq 230 at the check, no gaps). One observation; the exact takeover time was not measured (lease TTL is 6 s).
