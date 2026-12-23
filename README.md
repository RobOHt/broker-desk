# BrokerDesk

**Live Demo:** https://broker-desk.robinzhongsh2.workers.dev  
**Stack:** TanStack Start · React 19 · TypeScript · StyleX (`@stylexjs/stylex`) · Effect-TS Typed RPC · Cloudflare Workers + SQLite Durable Objects (`ctx.storage.sql`) · Node 22 `node:sqlite` · Docker · Vitest

BrokerDesk is a full-stack Canadian insurance brokerage workspace unifying **Ava-style omnichannel servicing (Voice, iMessage, SMS, Email)**, **Peter-style 6-lens pre-bind compliance QA**, and **Edward inline policy/regulatory citations** on top of a single strongly-consistent SQLite Durable Object state machine and Effect-TS typed RPC layer.

![Ava Live Omnichannel Inbox](docs/uat/01-ava-inbox-live.png)

## Why This Exists

Canadian P&C brokerages running AI servicing agents face three interconnected full-stack engineering problems:

1. **Takeover Concurrency & Double-Send Races (General Magic Terms §5.3 & RIBA s. 2(2)(f)):** When a licensed broker clicks **Take Over** while an autonomous agent still has an in-flight reply generating, naive webhook/REST handlers allow both messages to send over SMS/iMessage. BrokerDesk enforces atomic ownership transitions via SQL optimistic concurrency locking (`UPDATE threads SET owner = 'broker', version = version + 1 WHERE id = ? AND version = ?`), deterministically fencing stale in-flight agent commits with a typed Effect `409 HandoffVersionConflict` error (`0` duplicate messages across 50 seeded concurrent race rounds).
2. **Channel & Regulatory Hygiene (CASL, PIPEDA, RIBO Guidance 006):** Raw Ontario driver's licences and payment card numbers over unencrypted SMS are automatically masked in SQLite and rejected with `422 PiiOverSmsBlocked`, while encrypted iMessage routes masked PII cleanly into the live call alongside a 4-digit `YES <code>` confirmation lock and mandatory *"This is not a confirmation of coverage"* disclaimer. `STOP` / `UNSUBSCRIBE` enforces immediate atomic SQL opt-out (`403 CaslOptOutBlocked`) across all outbound channels.
3. **Same-Day Pre-Bind E&O Diff & 6-Lens QA (Peter):** Scores every call and message thread across **six Canadian compliance lenses** (`L1 Core Underwriting Quality`, `L2 Code of Conduct`, `L3 Carrier Manual Compliance`, `L4 Brokerage Standard Process`, `L5 TAC & UDAP`, `L6 RIBO Guidance`), pairs `BROKER SAID` against `PETER WOULD HAVE SAID`, and diffs promises extracted from the transcript against the actual bound policy schedule (catching omitted Overland Water endorsements, unsigned verbal Coverage Rejection Forms, single-signature OPCF 28A confirmations, post-bind RIBO/TAC disclosures, and missing O. Reg. 991 s. 10 unlicensed-insurer consents) before the policy goes out.

## What to Try on the Live URL

1. **SQL Optimistic Lock Race Lab (`/` — Owen Fraser):** Click **Simulate Race Condition** to fire a Broker Takeover racing against an in-flight Ava reply on the same SQL version. Watch SQLite commit `v3 -> v4` for the licensed broker and fence Ava with `409 HandoffVersionConflict` (`0` duplicate sends).
2. **PII / CASL / RIBO Channel Guardrails (`/`):** Click **Licence over SMS (PII Block)** to trigger `422 PiiOverSmsBlocked` with log masking, **Text YES 4827** to file `CHG-20931`, or switch to **Priya Patel** to inspect the blocked Terms §5.3 RIBO draft side-by-side with her Economical policy schedule (`OW-01 Overland Water missing from bind`) and Edward citations.
3. **Peter 6-Lens Pre-Bind Workbench (`/peter`):** Inspect brokerage-wide L1–L6 scores, drill into `01_home_overland_water_ON.txt` or `02_home_renewal_reshop_SK.txt`, test Principal Broker override validation (`400 OverrideReasonRequired` on empty rationale), resolve a pre-bind E&O flag to watch SQLite KPIs recalculate live, or click **Upload & Score Transcript** to score a new Canadian call in real time.
4. **O. Reg. 991 Audit Ledger & Effect RPC Inspector (`/audit`):** Inspect the append-only SQLite `audit_events` table, live client RPC latency/error telemetry, export a full **RIBO Spot-Check Audit Bundle (JSON)**, or click **Reset Demo** to restore the seeded workspace.

## Screenshots from Live Cloudflare Workers UAT

| SQL Optimistic Lock Race Fenced (`409 HandoffVersionConflict`) | Terms §5.3 RIBO Handoff + Side-by-Side Policy File |
| --- | --- |
| ![Race Condition Fenced](docs/uat/02-race-condition-fenced.png) | ![RIBO Handoff and Policy File](docs/uat/03-ribo-handoff-policy.png) |

| Peter 6-Lens Compliance Overview | Peter Drill-Down (`BROKER SAID` vs `PETER WOULD HAVE SAID` + Pre-Bind Diff) |
| --- | --- |
| ![Peter Overview](docs/uat/04-peter-overview.png) | ![Peter Drill-Down](docs/uat/05-peter-drilldown-resolved.png) |

![O. Reg. 991 SQL Audit Ledger and Effect RPC Inspector](docs/uat/06-audit-rpc-inspector.png)

## Architecture

- **Frontend:** TanStack Start (`@tanstack/react-start` + `@tanstack/react-router`) with React 19 SSR and build-time atomic CSS compiled by StyleX (`@stylexjs/stylex` + `@stylexjs/unplugin`).
- **Typed Domain & RPC Layer:** `effect` (`Effect.gen`, `Schema`, `Data.TaggedError`, `Context.Tag`, `Layer`) over `POST /api/rpc/:procedure` with structured HTTP status mapping (`409` conflict, `422` PII/code validation, `403` RIBO/CASL policy block, `400` schema/override validation).
- **Dual SQLite Parity:** A single `SqlExecutor` interface runs identical SQLite DDL, transactions, and optimistic-concurrency updates on:
  - **Production:** Cloudflare Workers + SQLite-backed Durable Object (`BrokerWorkspaceDO` via `ctx.storage.sql` + live `/api/events` SSE fan-out, defined in `cloudflare.config.ts`).
  - **Local Tests & Docker:** Node 22 built-in `node:sqlite` (`DatabaseSync`) with zero native addon build step.

## Verification & Blind Compliance Benchmark

### Automated Tests (`npm test`)

All 5 Vitest suites (11 test cases including a 50-round concurrent race stress test and 14 unseen blind compliance transcripts) pass in ~250ms:

- `tests/handoff-race.test.ts` — Verifies atomic SQL takeover, stale-version rejection (`409 HandoffVersionConflict`), and **0 duplicate outbound messages across 50 alternating Broker-vs-Ava concurrent races**.
- `tests/channels-compliance.test.ts` — Verifies unencrypted SMS PII blocking & log masking, encrypted iMessage PII routing, 4-digit `YES <code>` verification lock, atomic CASL `STOP` suppression across subsequent broker replies, and Terms §5.3 RIBO pending action escalation & approval.
- `tests/peter-engine.test.ts` — Verifies Overland Water promise-vs-bound E&O diffing, Principal Broker `400 OverrideReasonRequired` enforcement, and live SQLite score recalculation.
- `tests/rpc-integration.test.ts` — Verifies Effect `Schema` validation, HTTP RPC serialization, and O. Reg. 991 RIBO Spot-Check JSON bundle export.
- `tests/blind-holdout.test.ts` — Evaluates the deterministic 6-lens Peter scorer against **14 unseen Canadian brokerage transcripts** (`tests/blind-holdout-cases.json`) authored completely blind to `src/domain/peter-engine.ts`:
  - **First-run blind score (unmodified engine):** **12/14** violation detection with **3/3 (0 false positives)** on compliant calls. The blind run exposed three real natural-language gaps: Ontario TAC steering phrased as *"no point running quotes / underwriting filter"*, wider moral-hazard phrasing (*"leave rideshare and delivery completely off the auto application"*), and coercive deadline framing (*"if you don't sign before 5 PM ... price is going to double"*).
  - **Post-hardening score:** **14/14** detection with **0 false positives**.

### Live End-to-End Browser UAT

Verified directly against `https://broker-desk.robinzhongsh2.workers.dev` in Chromium:
- Live `/api/health` returning `Cloudflare Workers + SQLite Durable Object` (`25 ms` worker startup).
- Simulated Broker-vs-Ava race condition proving `v3 -> v4` lock commit and `409 HandoffVersionConflict` fencing.
- Verified `422 PiiOverSmsBlocked` masking, Terms §5.3 RIBO draft approval (`v4 -> v5`), `400 OverrideReasonRequired`, live pre-bind flag resolution updating SQLite KPIs, real-time transcript upload & scoring, RIBO Spot-Check JSON download (`28,991 bytes`), and full SQLite persistence surviving both a full Worker redeploy and hard browser reload.

## Running Locally

```bash
npm install
npm run typecheck
npm test
npm run dev
```

Or with Docker:

```bash
docker compose up --build
```

Deploy to Cloudflare Workers:

```bash
npm run deploy
```

## Limitations & What Production Would Add

BrokerDesk simulates Canadian brokerage workflows deterministically against public FSRA, RIBO, O. Reg. 991, and CASL rules without connecting to live carrier portals, Applied Epic production tenants, Clerk org SSO, or live Zoom Phone / Twilio / Apple Business Chat webhooks. Production deployment would pair this Durable Object ownership lock and Effect RPC layer with real carrier-manual retrieval (Edward), live voice/iMessage webhooks, and brokerage-scoped RBAC.
