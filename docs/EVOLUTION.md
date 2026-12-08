# EvalLoom — Engineering Evolution & Milestone Tracker

This document tracks the incremental engineering progress of **EvalLoom** across milestones, linking architecture decisions, delivered packages, verification results, and upcoming work.

---

## Current Status

- **Active Phase:** Phase 2 — Observability (MVP v0.1)
- **Completed Milestones:** Milestone 0 (Governance & ADRs), Milestone 1 (Foundation), Milestone 2 (Ingestion & Query HTTP API), Milestone 3 (`@evalloom/sdk` & `examples/basic-agent`)
- **Next Milestone:** Milestone 4 — Operational Dashboard (`apps/web` Angular 22 + Playwright E2E)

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

---

## Upcoming Milestones (MVP v0.1)

- [x] **Milestone 3 — TypeScript SDK & Executable Example**
  - `@evalloom/sdk`: `AsyncLocalStorage` context propagation, edge redaction, async batch queue, retry with backoff, strict fail-open behavior (never crashes host agent).
  - `examples/basic-agent`: runnable instrumented agent demonstrating multi-span execution, tool calls, error capture, and cloud/local model telemetry.
  - Fast functional tests verifying wire payloads against `@evalloom/contracts` over real HTTP.
- [ ] **Milestone 4 — Operational Dashboard (`apps/web`) & E2E**
  - Angular 22 standalone + Signals dashboard: project/API key management, execution list, hierarchical trace waterfall/tree viewer, latency & token/cost metrics overview.
  - Playwright E2E vertical smoke test.

## Post-MVP Roadmap

- [ ] **Phase 3 — Evaluation Engine:** Datasets, deterministic & LLM-as-a-judge evaluators, baselines, Valkey + BullMQ worker (`apps/worker`).
- [ ] **Phase 4 — Experimentation:** Provider abstraction (OpenAI, Anthropic, Gemini, DeepSeek, Ollama), cloud-vs-local experiment runner, published reproducible benchmarks.
- [ ] **Phase 5 — Production Readiness:** Deterministic tool-call replay with recorded fixtures, CI/CD regression gates, OLAP telemetry adapter path, npm publication of `@evalloom/sdk`.
