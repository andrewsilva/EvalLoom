# EvalLoom — Engineering Evolution & Milestone Tracker

This document tracks the incremental engineering progress of **EvalLoom** across milestones, linking architecture decisions, delivered packages, verification results, and upcoming work.

---

## Current Status

- **Active Phase:** Phase 5 — Production Readiness & Live Verification (Milestones 0–8 + Live Multi-Provider Study Complete)
- **Completed Milestones:** Milestone 0 (Governance & ADRs), Milestone 1 (Foundation), Milestone 2 (Ingestion & Query HTTP API), Milestone 3 (`@evalloom/sdk` & `examples/basic-agent`), Milestone 4 (`apps/web` Angular 22 Dashboard & Playwright E2E), Milestone 5 (`@evalloom/evaluations`, Datasets, Baselines & Regression Gates), Milestone 6 (`@evalloom/providers` & Cloud-vs-Local Experiment Runner), Milestone 7 (Deterministic Tool Replay, LLM-as-a-Judge, CI Regression Gate CLI & SDK Benchmark), Milestone 8 (Valkey 8 + BullMQ 6 Async Worker & Live Multi-Provider Benchmark Proof)
- **Next Optional Scale-Out Track:** OLAP telemetry adapter (ClickHouse/TimescaleDB), npm registry release of `@evalloom/sdk`

---

## Milestone History

### Milestone 0 — Open-Source Governance & Architecture (Phase 0) — Done

- Established Apache 2.0 licensing, `README.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, and GitHub issue/PR templates.
- Documented Architecture Decision Records [ADR-0001 through ADR-0007](adr/README.md) and [Architecture Overview](architecture/overview.md).
- Resolved project naming conflict by adopting **EvalLoom** (`@evalloom/*`).

### Milestone 1 — Monorepo Foundation, Domain & Persistence (Phase 1) — Done

- Bootstrapped Nx 24 + pnpm 10 monorepo with TypeScript 6.0 strict mode, ESLint 10 `@nx/enforce-module-boundaries`, Vitest 5, and GitHub Actions CI ([ci.yml](../.github/workflows/ci.yml)).
- Added local PostgreSQL 18 via Docker Compose (`docker-compose.yml`).
- Implemented `@evalloom/contracts` (Zod 4 schemas + `gen_ai.*` / `mcp.*` constants).
- Implemented `@evalloom/core` (zero-infra domain: ports, timing-safe SHA-256 API keys, recursive PII/secret redactor, versioned pricing including `$0` for Ollama, cycle-safe `buildSpanTree`, and `ProjectService` / `AgentService` / `TelemetryService`).
- Implemented `@evalloom/persistence` (Drizzle ORM schema for the 5 MVP tables, versioned SQL migrations, idempotent span batch upsert, and SQL `percentile_cont` P50/P95/P99 queries).

### Milestone 2 — Ingestion & Query HTTP API (`apps/api`) (Phase 2) — Done

- Created `@evalloom/api` with **Fastify 5**, **Zod 4** (`fastify-type-provider-zod`), **OpenAPI 3.1** (`/docs` and `/docs/json`), Helmet, CORS, and configurable rate limiting.
- Implemented manual DI composition root (`src/container.ts`) wired to PostgreSQL repositories (`@evalloom/persistence`) and domain services (`@evalloom/core`).
- Implemented API key authentication (`Authorization: Bearer <key>` and `x-api-key`) with secret-redacted request logging and strict per-project isolation.
- Implemented HTTP endpoints:
  - Health & Readiness: `GET /health`, `GET /ready`
  - Projects & API Keys: `POST/GET /v1/projects`, `GET /v1/projects/:projectId`, `POST/GET /v1/projects/:projectId/api-keys`, `DELETE /v1/projects/:projectId/api-keys/:keyId`
  - Agent Registry: `POST/GET /v1/agents` (API key), `POST/GET /v1/projects/:projectId/agents`
  - Telemetry Ingestion & Exploration: `POST /v1/ingest/batch` (`202 Accepted`), `GET /v1/traces`, `GET /v1/traces/:traceId` (with deterministic `spanTree`), `GET /v1/metrics/overview` (plus `/v1/projects/:projectId/*` dashboard routes)
- Added fast, non-mocked functional HTTP test suite (`apps/api/src/api.functional.spec.ts`) exercising real Fastify routing, Zod validation, OpenAPI 3.1 generation, real `@evalloom/core` use cases (hashing, redaction, pricing, span trees), cross-project isolation, key revocation, `metadata_only` privacy, and `429` rate limiting.

#### Verification Snapshot (Milestone 2)

| Check                      | Scope                                                                 | Result                                                          |
| -------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------- |
| `nx run-many -t build`     | `contracts`, `core`, `persistence`, `api`                             | 4/4 passed                                                      |
| `nx run-many -t typecheck` | `contracts`, `core`, `persistence`, `api`                             | 4/4 passed                                                      |
| `nx run-many -t lint`      | `contracts`, `core`, `persistence`, `api`                             | 4/4 passed (ESLint boundaries enforced)                         |
| `nx run-many -t test`      | `contracts` (5), `core` (12), `persistence` (2), `api` (4 functional) | 23/23 tests passed                                              |
| `pnpm test:integration`    | PostgreSQL integration suite (`persistence`)                          | Pending local Docker Desktop daemon (runs in GitHub Actions CI) |

### Milestone 3 — Fail-Open TypeScript SDK & Executable Example (Phase 2) — Done

- Implemented `@evalloom/sdk` (`packages/sdk`, zero external runtime deps beyond `@evalloom/contracts`) following [ADR-0006](adr/0006-sdk-fail-open-and-edge-privacy-design.md):
  - `AsyncLocalStorage` context propagation across nested and concurrent `Promise.all` traces/spans (`SpanContextStore`).
  - Ergonomic typed instrumentation APIs: `trace()`, `span()`, `llmSpan()`, `toolSpan()`, `registerAgent()`, `flush()`, `shutdown()`, `getStats()`.
  - Automatic OpenTelemetry GenAI (`gen_ai.*`) attribute tagging.
  - Default edge redaction before payloads leave the host process (sensitive keys, Bearer tokens, API keys, JWTs, emails, credit cards, circular-reference protection, byte truncation, `metadata_only` / `redacted` / `full` modes).
  - Bounded in-memory queue (`maxQueueSize`), async batched HTTP delivery with `AbortSignal.timeout`, exponential backoff retries on `408`/`429`/`5xx` (never retrying `400`/`401`), and strict fail-open guarantees.
- Implemented `examples/basic-agent` (`@evalloom/example-basic-agent`): executable multi-step support triage agent combining tool spans (`read_only` + `mutating`), local Ollama (`llama3.2`, `$0`) and cloud OpenAI (`gpt-4o-mini`) LLM spans, and failure/retry capture.
- Added fast functional tests over real loopback HTTP sockets (`packages/sdk/src/sdk.functional.spec.ts` and `examples/basic-agent/src/agent.spec.ts`) validating wire payloads directly against `IngestBatchRequestSchema`.

#### Verification Snapshot (Milestone 3)

| Check                      | Scope                                                                                            | Result                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------- |
| `nx run-many -t build`     | `contracts`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`                          | 6/6 passed                              |
| `nx run-many -t typecheck` | `contracts`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`                          | 6/6 passed                              |
| `nx run-many -t lint`      | `contracts`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`                          | 6/6 passed (ESLint boundaries enforced) |
| `nx run-many -t test`      | `contracts` (5), `core` (12), `persistence` (2), `sdk` (3), `api` (4), `example-basic-agent` (1) | 27/27 tests passed                      |

### Milestone 4 — Operational Dashboard (`apps/web`) & Playwright E2E (Phase 2 / MVP v0.1 Complete) — Done

- Built `@evalloom/web` with **Angular 22** (standalone components, zoneless change detection, Signals store) strictly consuming `@evalloom/contracts` (`scope:web -> scope:contracts`).
- Implemented operational views:
  - **Operational Overview (`/overview`):** KPI cards (executions, success rate, P50/P95/P99 latency, token consumption, USD cost, tool reliability), Performance by Model (with `LOCAL $0` badge for Ollama), Performance by Agent, and recent traces.
  - **Execution Traces & Hierarchical Span Explorer (`/traces`, `/traces/:traceId`):** status/agent/search filters, recursive span tree with proportional waterfall bars (`agent`, `llm`, `tool`, `chain`, `custom`), retry badges, and Span Inspector showing redacted payloads, structured errors, and OTel `gen_ai.*` attributes.
  - **Agent Registry (`/agents`):** registered agent list and inline agent registration form.
  - **Projects & API Keys (`/settings`):** project creation with auto-slug and privacy `captureMode`, one-time API key reveal with copy button and pre-filled `@evalloom/sdk` snippet, and key revocation.
- Added local seeded demo server (`apps/api/src/dev-demo-server.ts`, `pnpm --filter @evalloom/api dev:demo`) backed by real Fastify 5 + real `@evalloom/core` services for instant visual inspection and E2E testing without requiring PostgreSQL.
- Added unit tests (`apps/web/src/app/core/formatters.spec.ts`) and Chromium **Playwright E2E** vertical flow test (`apps/web/e2e/dashboard.e2e.spec.ts`).

#### Verification Snapshot (Milestone 4 — MVP v0.1 Complete)

| Check                      | Scope                                                                                                       | Result                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `nx run-many -t build`     | `contracts`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web` (93.1 kB initial transfer)   | 7/7 passed                              |
| `nx run-many -t typecheck` | `contracts`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                              | 7/7 passed                              |
| `nx run-many -t lint`      | `contracts`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                              | 7/7 passed (ESLint boundaries enforced) |
| `nx run-many -t test`      | `contracts` (5), `core` (12), `persistence` (2), `sdk` (3), `api` (4), `example-basic-agent` (1), `web` (3) | 30/30 tests passed                      |
| `nx run web:e2e`           | Playwright Chromium E2E against live Fastify 5 API + Angular 22 dev server                                  | 1/1 vertical suite passed (1.4s test)   |

### Milestone 5 — Evaluation Engine, Datasets & Regression Gates (Phase 3) — Done

- Documented [ADR-0008](adr/0008-deterministic-evaluation-engine-and-regression-gates.md) for zero-infra deterministic evaluation architecture.
- Added evaluation contracts (`Dataset`, `DatasetItem`, `EvaluatorConfig`, `EvaluationRun`, `EvaluationResult`, `RegressionComparison`) to `@evalloom/contracts`.
- Created `@evalloom/evaluations` (`packages/evaluations`, `scope:evaluations`) with 7 reproducible deterministic evaluators (`exact_match`, `contains`, `regex`, `json_schema`, `tool_call_accuracy`, `latency_threshold`, `cost_threshold`), JSONL dataset parser, and baseline-vs-candidate regression comparator.
- Added `EvaluationService` in `@evalloom/core` supporting **Trace-to-Dataset promotion**, JSON/JSONL import, deterministic evaluation runs, atomic baseline switching, and regression checks.
- Added PostgreSQL migration [0001_evaluations_schema.sql](../packages/persistence/migrations/0001_evaluations_schema.sql) and `PgEvaluationRepository` in `@evalloom/persistence`.
- Exposed OpenAPI-documented REST endpoints in `@evalloom/api` (`/datasets`, `/items/import`, `/from-traces`, `/evaluations/runs`, `/baseline`, `/evaluations/compare`) with functional HTTP tests (`evaluations.functional.spec.ts`).
- Added **Evaluations & Regression Gates** view (`/evaluations`) in `@evalloom/web` showing cloud-vs-local baseline comparisons, per-evaluator deltas, run result inspection, and JSONL dataset creation.
- Isolated Playwright E2E ports (`3109`/`4209` via `proxy.e2e.conf.json`) so E2E runs cleanly alongside active local dev servers.

#### Verification Snapshot (Milestone 5)

| Check                      | Scope                                                                                                                          | Result                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| `nx run-many -t build`     | `contracts`, `evaluations`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                                  | 8/8 passed                              |
| `nx run-many -t typecheck` | `contracts`, `evaluations`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                                  | 8/8 passed                              |
| `nx run-many -t lint`      | `contracts`, `evaluations`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                                  | 8/8 passed (ESLint boundaries enforced) |
| `nx run-many -t test`      | `contracts` (5), `evaluations` (3), `core` (12), `persistence` (2), `sdk` (3), `api` (5), `example-basic-agent` (1), `web` (3) | 34/34 tests passed                      |
| `nx run web:e2e`           | Playwright Chromium E2E covering Overview, Traces/Redaction, Evaluations/Regression Gate, and Projects & API Keys              | 1/1 vertical suite passed (1.5s test)   |

### Milestone 6 — Provider Abstraction & Cloud-vs-Local Experiment Runner (Phase 4) — Done

- Documented [ADR-0009](adr/0009-vendor-neutral-provider-abstraction-and-experiment-runner.md) for zero-SDK vendor-neutral LLM adapters and Clean Architecture decoupling via `LlmExecutionPort`.
- Added provider and experiment contracts (`ProviderKind`, `LlmCompletionRequest/Response`, `ProviderCatalogEntry`, `ExperimentVariantConfig`, `ExperimentSummary`, `ExperimentDetail`) to `@evalloom/contracts`.
- Built `@evalloom/providers` (`packages/providers`, `scope:providers`) over native Node.js `fetch` supporting **OpenAI**, **Anthropic**, **Google Gemini**, **DeepSeek**, **Ollama (local `$0`)**, and **OpenAI-compatible** servers, verified with loopback HTTP wire tests (`providers.functional.spec.ts`).
- Built `ExperimentService` in `@evalloom/core` executing multi-variant experiments over versioned datasets, persisting linked `EvaluationRun`s and computing quality/latency/cost highlights.
- Added PostgreSQL migration [0002_experiments_schema.sql](../packages/persistence/migrations/0002_experiments_schema.sql) and `PgExperimentRepository` in `@evalloom/persistence`.
- Exposed `GET /v1/providers` and `POST/GET /v1/projects/:projectId/experiments` in `@evalloom/api` with functional HTTP tests (`experiments.functional.spec.ts`).
- Built **Cloud vs Local Experiments** workbench (`/experiments`) in `@evalloom/web` with provider status strip, live experiment runner form, and comparison matrix highlighting Best Quality, Fastest, and Lowest Cost (`LOCAL $0`).
- Converted `ProjectsSettingsPageComponent` form state to Angular Signals for full zoneless consistency (surfaced by Playwright E2E).

#### Verification Snapshot (Milestone 6)

| Check                      | Scope                                                                                                                                           | Result                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `nx run-many -t build`     | `contracts`, `evaluations`, `providers`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                                      | 9/9 passed                              |
| `nx run-many -t typecheck` | `contracts`, `evaluations`, `providers`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                                      | 9/9 passed                              |
| `nx run-many -t lint`      | `contracts`, `evaluations`, `providers`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                                      | 9/9 passed (ESLint boundaries enforced) |
| `nx run-many -t test`      | `contracts` (5), `evaluations` (3), `providers` (2), `core` (12), `persistence` (2), `sdk` (3), `api` (6), `example-basic-agent` (1), `web` (3) | 37/37 tests passed                      |
| `nx run web:e2e`           | Playwright Chromium E2E covering Overview, Traces/Redaction, Evaluations/Regression Gate, Live Experiments Workbench, and Projects & API Keys   | 1/1 vertical suite passed (1.3s test)   |

### Milestone 7 — Deterministic Safe Replay, LLM-as-a-Judge, CI Gate CLI & Benchmark (Phase 5) — Done

- Documented [ADR-0010](adr/0010-deterministic-tool-replay-and-ci-regression-gates.md) for safe simulated-tool replay, pluggable LLM-as-a-judge, and CI regression gating.
- Added replay contracts (`ReplayTraceInput`, `SimulatedToolFixture`, `ReplayStepDiff`, `TraceReplayResult`) and `llm_judge` evaluator contract in `@evalloom/contracts`.
- Implemented `evaluateWithLlmJudge` in `@evalloom/evaluations` (with safe JSON verdict parsing and malformed-output fallback) and wired optional `LlmExecutionPort` into `EvaluationService`.
- Implemented `ReplayService` in `@evalloom/core` and exposed `POST /v1/projects/:projectId/traces/:traceId/replay` in `@evalloom/api`, blocking live execution of all `mutating`/`external` tool calls and replaying recorded tool fixtures safely with latency/cost/output diffs (`replay.functional.spec.ts`).
- Added **Safe Replay (Simulated Tool Fixtures)** panel directly inside the Angular Trace Explorer (`traces-page.component.ts`), plus native zoneless Signal bindings in `ProjectsSettingsPageComponent`.
- Added CI/CD regression gate CLI (`evalloom-gate` / `runRegressionGate` in `@evalloom/sdk`) returning exit code `0` on pass and `1` on regression.
- Added reproducible SDK overhead micro-benchmark (`benchmarks/sdk-overhead.mts`, `pnpm bench:sdk`).

#### Verification Snapshot (Milestone 7 — Phase 5 Core Complete)

| Check                      | Scope                                                                                                                                           | Result                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `nx run-many -t build`     | `contracts`, `evaluations`, `providers`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web` (99.6 kB initial transfer)           | 9/9 passed                              |
| `nx run-many -t typecheck` | `contracts`, `evaluations`, `providers`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                                      | 9/9 passed                              |
| `nx run-many -t lint`      | `contracts`, `evaluations`, `providers`, `core`, `persistence`, `sdk`, `api`, `example-basic-agent`, `web`                                      | 9/9 passed (ESLint boundaries enforced) |
| `nx run-many -t test`      | `contracts` (5), `evaluations` (4), `providers` (2), `core` (12), `persistence` (2), `sdk` (4), `api` (7), `example-basic-agent` (1), `web` (3) | 40/40 tests passed                      |
| `nx run web:e2e`           | Playwright Chromium E2E covering Overview, Traces/Redaction, **Safe Replay**, Evaluations/Regression Gate, Live Experiments, and Projects/Keys  | 1/1 vertical suite passed (1.4s test)   |

#### Measured SDK Overhead Benchmark (`pnpm bench:sdk`)

- **Environment:** Node `v22.23.1` | `win32 x64` | `AMD Ryzen 5 7600 6-Core Processor`
- **Workload:** `2,000` instrumented `llmSpan` calls (`captureMode=redacted` with PII/secret redaction, `AsyncLocalStorage`, `batchSize=200`)
- **Measured Results:**
  - Uninstrumented baseline: `0.55 ms`
  - SDK enqueue + edge redaction: `58.99 ms` (**`29.2 µs/span`** overhead)
  - End-to-end with loopback HTTP batch flush (10 batches): `210.88 ms` (**`9,484 spans/sec`**, `0` dropped, `0` failed, `+9.18 MB` heap delta)
- **Limitations:** Loopback HTTP collector without PostgreSQL write latency; single-process Node.js event loop.

---

## Completed Milestones

- [x] **Milestone 0 — Open-Source Governance & ADRs**
- [x] **Milestone 1 — Foundation (`contracts`, `core`, `persistence`, CI)**
- [x] **Milestone 2 — Ingestion & Query HTTP API (`apps/api`)**
- [x] **Milestone 3 — TypeScript SDK & Executable Example (`@evalloom/sdk`, `examples/basic-agent`)**
- [x] **Milestone 4 — Operational Dashboard (`apps/web`) & Playwright E2E**
- [x] **Milestone 5 — Evaluation Engine, Datasets & Regression Gates (`@evalloom/evaluations`, migration `0001`, API & UI)**
- [x] **Milestone 6 — Provider Abstraction & Cloud-vs-Local Experiment Runner (`@evalloom/providers`, migration `0002`, API & UI)**
- [x] **Milestone 7 — Deterministic Safe Replay, LLM-as-a-Judge, CI Regression Gate CLI & SDK Benchmark**
- [x] **Release `v0.1.0` — Portfolio Polish, Real Dashboard Screenshots (`docs/assets`), Full PG Integration Tests & Playwright E2E in CI**
- [x] **Milestone 8 — Async Scale-Out Worker (`apps/worker` Valkey 8 + BullMQ 6, `/async` & `/jobs/:jobId` APIs, [ADR-0011](adr/0011-valkey-bullmq-async-worker-architecture.md))** — 10/10 workspace projects green, 43/43 unit/functional tests passing
- [x] **Live Infrastructure Verification (Docker PostgreSQL 18 + Valkey 8)** — Fixed PostgreSQL 18 Docker volume mount (`/var/lib/postgresql`), verified transactional SQL migrations `0000`–`0002`, passed `persistence:test:integration` (2/2 in 162ms) and live `worker:test:integration` BullMQ -> Valkey 8 -> PostgreSQL 18 roundtrip (1/1 in 205ms), and enabled Valkey 8 in GitHub Actions CI.
- [x] **Live Multi-Provider Thesis Proof & Visual Assets (`examples/multi-provider-agent`, [benchmarks/multi-provider-study.md](../benchmarks/multi-provider-study.md))** — Executed real live APIs (**Claude Sonnet 5.5 vs DeepSeek Chat vs Gemini 3.5 Flash Lite**) over 8 enterprise triage cases + `llm_judge` + `evalloom-gate` + Safe Replay (`-94.0%` benchmark cost on DeepSeek at `100%` pass rate; `evalloom-gate` blocked Gemini regression; Safe Replay blocked `1` mutating PagerDuty call at `-78.4%` cost); updated `docs/assets/` with live PostgreSQL 18 screenshots and Playwright-recorded animated walkthrough GIF (`docs/assets/evalloom-demo.gif`).

## Optional Scale-Out Track (Post-v0.1)

- [x] Valkey + BullMQ async evaluation/experiment worker (`apps/worker`)
- [ ] OLAP telemetry storage adapter (ClickHouse / TimescaleDB) via existing `TelemetryRepository` port
- [ ] Public npm registry release of `@evalloom/sdk` & `@evalloom/contracts`
