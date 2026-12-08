# EvalLoom

**Open-source evaluation, observability, and experimentation platform for AI agents.**

EvalLoom is a vendor-neutral engineering platform designed to trace, debug, evaluate, and benchmark AI agents across cloud and local LLM providers — built with Clean Architecture, strict TypeScript contracts, OpenTelemetry GenAI (`gen_ai.*`) alignment, and privacy-by-design defaults.

> **Status:** All 5 core roadmap phases implemented (Observability, Evaluation Engine, Multi-Provider Cloud-vs-Local Experiments, Deterministic Safe Replay, LLM-as-a-Judge & CI Regression Gate CLI). APIs are pre-`v1.0` and ready for real-world testing. Track full engineering history in [docs/EVOLUTION.md](docs/EVOLUTION.md).

---

## Why EvalLoom?

AI engineering teams need concrete answers before shipping agents to production:

- Is my agent executing its multi-step workflow and tool calls accurately?
- Why did a specific execution fail, retry, or stall?
- Which model delivers the best cost-to-quality ratio for this workload?
- Can a local model (via Ollama) replace a commercial API without breaking structured outputs or tool accuracy?
- Did a prompt, model, or tool change introduce a regression?

EvalLoom focuses on four core engineering principles:

1. **OpenTelemetry GenAI (`gen_ai.*`) Alignment:** First-class support for standardized GenAI, agent, tool, and MCP attributes alongside an ergonomic TypeScript SDK.
2. **Fail-Open SDK & Edge Privacy:** Telemetry must never crash the instrumented agent. The `@evalloom/sdk` buffers asynchronously, redacts secrets/PII at the edge by default, and drops gracefully if the collector is unreachable.
3. **Cloud-to-Local Experimentation (Planned — Phase 3/4):** Convert captured traces into versioned evaluation datasets and compare cloud providers against local Ollama models on accuracy, latency, and cost.
4. **Deterministic Tool-Call Replay (Planned — Phase 4/5):** Re-run agent reasoning loops with recorded tool fixtures to prevent unintended external side effects.

---

## Architecture Overview

EvalLoom starts as a **Modular Monolith** inside an Nx monorepo with strict module boundary enforcement:

```text
├── apps/
│   ├── api/                 # Fastify v5 HTTP API, Zod v4 validation, OpenAPI
│   └── web/                 # Angular v22 operational dashboard
├── packages/
│   ├── contracts/           # Zod v4 schemas, shared types, gen_ai.* semantics
│   ├── core/                # Domain entities, ports, redaction, pricing, use cases
│   ├── persistence/         # Drizzle ORM + PostgreSQL repository adapters
│   └── sdk/                 # Fail-open TypeScript instrumentation SDK (@evalloom/sdk)
├── examples/
│   └── basic-agent/         # Executable instrumented agent example
└── docs/
    ├── architecture/        # Architecture diagrams & domain model
    └── adr/                 # Architecture Decision Records (ADR-001+)
```

See [docs/architecture/overview.md](docs/architecture/overview.md) and [docs/adr/](docs/adr/) for detailed design decisions and trade-offs.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Monorepo | Nx 24 + pnpm |
| Language | TypeScript 6.0 (strict mode) |
| Backend API | Node.js LTS + Fastify 5 + Zod 4 + OpenAPI |
| Database & ORM | PostgreSQL 18 + Drizzle ORM |
| Front-end | Angular 22 (standalone + Signals) |
| Testing | Vitest 5 (unit/integration) + Playwright (E2E) |
| Local Infra | Docker Compose |

---

## Local Development Quickstart

### Prerequisites

- **Node.js** `>=22.22.3` (v22 LTS / v24 LTS / v26 LTS)
- **pnpm** `10.x`
- **Docker** (with Docker Compose v2)

### Setup & Verification

```bash
# 1. Copy local environment defaults
cp .env.example .env

# 2. Start PostgreSQL locally
docker compose up -d

# 3. Install workspace dependencies
pnpm install

# 4. Run SQL migrations
pnpm --filter @evalloom/persistence db:migrate

# 5. Build, lint, typecheck, and run unit tests
pnpm build
pnpm lint
pnpm typecheck
pnpm test

# 6. Start the Ingestion & Query API (OpenAPI UI at http://localhost:3100/docs)
DATABASE_URL=postgresql://evalloom:evalloom_dev_password@localhost:5432/evalloom pnpm --filter @evalloom/api dev
# (Or run the seeded in-memory demo API without Docker: pnpm --filter @evalloom/api dev:demo)

# 7. Start the Angular Operational Dashboard (http://localhost:4200)
pnpm --filter @evalloom/web serve

# 8. Run the instrumented example agent (set EVALLOOM_API_KEY after creating a project & API key)
EVALLOOM_ENDPOINT=http://localhost:3100 EVALLOOM_API_KEY=evl_live_... pnpm --filter @evalloom/example-basic-agent start

# 9. Run Playwright E2E vertical smoke test (isolated ports 3109/4209)
pnpm e2e

# 10. Run reproducible @evalloom/sdk overhead micro-benchmark
pnpm bench:sdk

# 11. Run PostgreSQL integration tests
DATABASE_URL=postgresql://evalloom:evalloom_dev_password@localhost:5432/evalloom pnpm test:integration
```

---

## Roadmap

- **Phase 0 — Discovery & Architecture:** Competitive analysis, ADRs 001–007, minimal domain model, MVP scope.
- **Phase 1 — Foundation:** Nx monorepo, PostgreSQL via Docker Compose, `@evalloom/contracts`, `@evalloom/core`, `@evalloom/persistence`, CI pipeline.
- **Phase 2 — Observability (MVP v0.1):** Ingestion API, API key auth, `@evalloom/sdk`, executable agent example, Angular trace explorer & metrics dashboard, E2E verification.
- **Phase 3 — Evaluation:** Datasets, deterministic & LLM-as-a-judge evaluators, baselines, async worker queue (Valkey/BullMQ).
- **Phase 4 — Experimentation:** Provider abstraction (OpenAI, Anthropic, Gemini, DeepSeek, Ollama), cloud-vs-local workbench, benchmarks.
- **Phase 5 — Production Readiness:** Deterministic tool replay, CI/CD regression gates, OLAP telemetry adapter path, npm SDK publishing.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md) before opening a pull request.

## License

Licensed under the [Apache License 2.0](LICENSE).
