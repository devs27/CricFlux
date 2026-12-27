# CricFlux architecture

All diagrams are [Mermaid](https://mermaid.js.org); GitHub, VS Code and most Markdown viewers render them.

## 1. System architecture

```mermaid
flowchart LR
  subgraph Clients
    B1[Browser / PWA]:::c
    B2[Browser / PWA]:::c
    LT[Load-test clients]:::c
  end

  subgraph Edge
    V[Vercel static hosting<br/>React SPA]
    LB[nginx / platform load balancer<br/>HTTP + WebSocket upgrade]
  end

  subgraph "Backend instances (identical image)"
    A1["API-1<br/>REST + WS hub<br/>outbox drainer · AI workers"]
    A2["API-2<br/>REST + WS hub<br/>outbox drainer · AI workers"]
    SIM(["Simulator leader<br/>(one of the instances, Redis-elected)"])
  end

  PG[(PostgreSQL<br/>source of truth)]
  R[(Redis<br/>pub/sub · leader lease · rate limits · presence)]
  LLM[[Gemini / Groq / OpenRouter<br/>optional]]

  B1 & B2 --> V
  B1 & B2 -- "REST + wss://" --> LB
  LT -- "wss://" --> LB
  LB --> A1 & A2
  A1 & A2 --> PG
  A1 & A2 <--> R
  SIM -. "runs inside" .- A1
  A1 & A2 -- "async, validated" --> LLM
  classDef c fill:#10223f,stroke:#2f7bff,color:#fff;
```

Key properties:

* **PostgreSQL is the source of truth.** Live match state lives in the `Innings.state` JSON column, not in process memory, so any instance can tick the simulator and a restarted instance resumes exactly where the match was.
* **Redis is for coordination only** (event fan-out between instances, simulator leader lease, sliding-window rate limits, client-count presence). Without `REDIS_URL` the app runs as a single instance with in-process equivalents.
* **The simulator is one logical producer.** Every instance can be a candidate; a Redis `SET NX PX` lease with an ownership token decides who ticks. A Postgres transaction-level advisory lock (`TICK_LOCK`) additionally serialises ticks, admin simulate calls and prediction submissions, so even a split-brain cannot produce duplicate or out-of-order sequence numbers.
* **AI never sits on the scoring path.** Commentary, summaries and moderation run asynchronously and fall back to deterministic text.

## 2. Ball lifecycle (write path)

```mermaid
sequenceDiagram
  autonumber
  participant L as Simulator leader
  participant DB as PostgreSQL
  participant O as Outbox drainer (any instance, advisory lock)
  participant E as EventBus (Redis pub/sub)
  participant H as WS hub (every instance)
  participant C as Clients
  participant AI as Commentary worker (on the ticking instance; sweeper on all)

  L->>DB: BEGIN; lock TICK_LOCK
  L->>DB: seq = MAX(seq)+1, INSERT Ball, update stats/scoreboard
  L->>DB: score the over if it just ended (idempotent)
  L->>DB: INSERT OutboxEvent (same transaction)
  L->>DB: COMMIT
  O->>DB: SELECT unpublished … FOR UPDATE (pg_try_advisory_xact_lock)
  O->>E: publish ball event (at-least-once)
  O->>DB: mark published
  E-->>H: ball event
  H-->>C: {"type":"ball","seq":N,…} (fan-out, tens of ms)
  L->>AI: enqueue ball after commit (bounded queue; 10 s sweeper repairs any gaps)
  AI->>DB: INSERT AICommentary (unique per ball)
  AI-->>E: commentary event
  E-->>H: commentary
  H-->>C: {"type":"commentary","seq":N,…}
```

Why an outbox? The ball and its event are committed atomically, so a crash between "save" and "broadcast" cannot lose an event: the next drain publishes it. Delivery is at-least-once, so clients de-duplicate by `seq`.

## 3. Reconnect and replay

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (lastSeq = 120)
  participant H as WS hub
  participant DB as PostgreSQL
  C-xH: connection drops (offline, sleep, deploy)
  Note over C: exponential backoff 0.5 s → 15 s with jitter<br/>instant retry on "online" / tab focus
  C->>H: wss://…/ws?matchId=demo&since=120
  H->>H: register client in BUFFERING mode, subscribe to live events
  H->>DB: SELECT balls WHERE seq > 120 ORDER BY seq (all, unpaginated)
  H-->>C: ball seq 121 (replay:true) … ball seq 134 (replay:true)
  H-->>C: commentary for those balls
  H-->>C: replay_done {from:121,to:134,count:14,scoreboard}
  H->>H: drain buffered live events (drop seq ≤ 134, sort by seq)
  H->>H: switch to LIVE (no await between last drain and switch)
  H-->>C: ball seq 135 (live)
  Note over C: dedupe by seq · detect gaps · repair via GET /balls?since=
```

Because the client is registered *before* the history query runs and live events are buffered, a ball produced during the replay is neither lost nor duplicated.

## 4. How "Ask the Match" stays grounded

```mermaid
flowchart TD
  Q[Question] --> S{Prompt-injection or<br/>private-data pattern?}
  S -- yes --> R1[Refuse: fixed safe answer]
  S -- no --> I[Rule-based intent match]
  I -- no match --> C{LLM configured?}
  C -- yes --> CL[LLM classifies into a CLOSED intent list<br/>never free text] --> I2[intent]
  C -- no --> UNS[Unsupported: say what it can answer]
  I --> F[Load facts from PostgreSQL<br/>via Prisma, not from the model]
  I2 --> F
  F --> D[Deterministic answer built from the facts]
  D --> L{LLM configured?}
  L -- yes --> P[LLM rephrases, facts-only prompt]
  P --> V{Every number in the reply<br/>appears in the facts?}
  V -- yes --> OUT[Return rephrased answer]
  V -- no --> OUT2[Return the deterministic answer]
  L -- no --> OUT2
  D -. "unsupported intent" .-> UNS
  OUT & OUT2 & UNS & R1 --> RESP["{ answer }"]
```

## 5. Database ER diagram

```mermaid
erDiagram
  User ||--o{ Prediction : makes
  User ||--o{ ChatMessage : writes
  User ||--o{ PushSubscription : registers
  User ||--o{ UserMatchPoints : accumulates
  User |o--o{ ModerationEvent : triggers
  Team ||--o{ Player : has
  Match ||--o{ MatchCycle : repeats
  MatchCycle ||--o{ Innings : contains
  MatchCycle ||--o{ Ball : has
  MatchCycle ||--o{ Prediction : scopes
  Innings ||--o{ Over : has
  Innings ||--o{ Ball : has
  Innings ||--o{ BatterStats : tracks
  Innings ||--o{ BowlerStats : tracks
  Innings ||--o{ Partnership : tracks
  Innings ||--o| InningsSummary : summarised_by
  Ball ||--o| AICommentary : narrated_by
  Prediction ||--o| PredictionResult : scored_as

  User { string id PK  string email UK  string passwordHash  Role role  string name  bool wicketPush }
  Team { string id PK  string code UK  string name }
  Player { string id PK  string teamId FK  int battingOrder  string name  PlayerRole role }
  Match { string id PK  string title  string format  bool simulatorPaused }
  MatchCycle { string id PK  string matchId FK  int cycleNumber  CycleStatus status  string resultText }
  Innings { string id PK  string cycleId FK  int number  int runs  int wickets  int legalBalls  json state }
  Over { string id PK  string inningsId FK  int number  int runs  int wickets  bool completed }
  Ball { string id PK  int seq UK  string cycleId FK  string inningsId FK  int overNumber  int deliveryNumber  int runs  ExtraType extra  bool isWicket  int shotDirection }
  BatterStats { string id PK  string inningsId FK  string playerId  int runs  int balls }
  BowlerStats { string id PK  string inningsId FK  string playerId  int legalBalls  int runs  int wickets }
  Partnership { string id PK  string inningsId FK  int wicket  int runs }
  Prediction { string id PK  string userId FK  string cycleId FK  int inningsNumber  int overNumber  string bucket  PredictionStatus status }
  PredictionResult { string id PK  string predictionId FK  int actualRuns  int points }
  UserMatchPoints { string id PK  string userId FK  string matchId  int totalPoints  int streak  int rank  int previousRank }
  ChatMessage { string id PK  string userId FK  string matchId  string text }
  AICommentary { string id PK  string ballId FK  string text  ContentSource source }
  InningsSummary { string id PK  string inningsId FK  json highlights  ContentSource source }
  ModerationEvent { string id PK  string userId FK  bool blocked  string[] categories  string source }
  OutboxEvent { bigint id PK  string type  int seq  json payload  datetime publishedAt }
  PushSubscription { string id PK  string userId FK  string endpoint UK }
```

Uniqueness constraints that carry the correctness guarantees: `Ball.seq`, `(cycleId, inningsNumber, overNumber, deliveryNumber)`, `Prediction (userId, cycleId, inningsNumber, overNumber)` (one prediction per user per innings per over per cycle), `PredictionResult.predictionId` (scored once), `AICommentary.ballId` (one line per ball), `UserMatchPoints (userId, matchId)`. The Prisma schema in `packages/database/prisma/schema.prisma` is authoritative; the diagram above lists the key columns only.

## 6. Frontend realtime data flow

```mermaid
flowchart LR
  WS[RealtimeClient<br/>backoff · heartbeat · dedupe · gap repair] --> ZS[(Zustand match store<br/>scoreboard · balls · commentary · chat)]
  WS -- throttled invalidation --> TQ[(TanStack Query cache<br/>scorecard · stats · leaderboard · predictions)]
  REST[REST /api/...] --> TQ
  ZS --> UI[React components]
  TQ --> UI
  SW[Service worker<br/>app shell + public GET snapshots only] -. offline .-> UI
```
