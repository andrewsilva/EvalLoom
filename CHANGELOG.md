# Changelog

All notable changes to **EvalLoom** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Optional **Valkey 8 + BullMQ 6** async job queue & worker (`apps/worker`, `@evalloom/worker`, `docker-compose.yml` `valkey` service) for background execution of multi-variant experiments and large evaluations ([ADR-0011](docs/adr/0011-valkey-bullmq-async-worker-architecture.md)).
- Async job endpoints in `@evalloom/api`: `POST /v1/projects/:projectId/experiments/async` (`202`), `POST /v1/projects/:projectId/evaluations/runs/async` (`202`), and project-isolated `GET /v1/projects/:projectId/jobs/:jobId`.

## [0.1.0] - 2026-12-08

First end-to-end vertical release covering Phases 0–5: Observability, Evaluation Engine, Multi-Provider Cloud-vs-Local Experiments, Deterministic Safe Replay, LLM-as-a-Judge, and CI/CD Regression Gates.

### Added
- **Governance & Architecture:** Apache 2.0 license, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, GitHub templates, [ADR-0001 through ADR-0010](docs/adr/README.md), architecture overview, and milestone tracker ([docs/EVOLUTION.md](docs/EVOLUTION.md)).
- **Monorepo & CI:** Nx 24 + pnpm 10 workspace, TypeScript 6.0 strict mode, ESLint 10 module boundaries, Vitest 5, PostgreSQL 18 Docker Compose setup, and GitHub Actions CI running build, lint, typecheck, unit tests, PostgreSQL integration tests, and Playwright Chromium E2E.
- **`@evalloom/contracts`:** Zod 4 schemas aligned to OpenTelemetry GenAI (`gen_ai.*` / `mcp.*`) semantic conventions for projects, API keys, agents, traces, spans, metrics, datasets, evaluators, experiments, and trace replay.
- **`@evalloom/core`:** Zero-infrastructure domain services (`ProjectService`, `AgentService`, `TelemetryService`, `EvaluationService`, `ExperimentService`, `ReplayService`), timing-safe SHA-256 API key hashing, recursive secret/PII redaction, versioned pricing (with `$0` for local Ollama), and cycle-safe `buildSpanTree`.
- **`@evalloom/persistence`:** Drizzle ORM PostgreSQL 18 schema, versioned transactional SQL migrations (`0000`–`0002`), idempotent batch span ingestion, SQL `percentile_cont` P50/P95/P99 queries, and PostgreSQL integration test suite.
- **`@evalloom/evaluations`:** 7 deterministic evaluators (`exact_match`, `contains`, `regex`, `json_schema`, `tool_call_accuracy`, `latency_threshold`, `cost_threshold`), pluggable `llm_judge`, JSONL parser, and baseline-vs-candidate regression comparator.
- **`@evalloom/providers`:** Vendor-neutral native `fetch` adapters for OpenAI, Anthropic, Google Gemini, DeepSeek, local Ollama, and OpenAI-compatible servers.
- **`@evalloom/sdk` & `examples/basic-agent`:** Fail-open TypeScript SDK (`AsyncLocalStorage`, edge redaction, bounded batching with exponential backoff retries), `evalloom-gate` CI regression gate CLI, executable hybrid-LLM example agent, and reproducible overhead micro-benchmark (`pnpm bench:sdk`).
- **`@evalloom/api`:** Fastify 5 HTTP API with Zod 4 type provider, OpenAPI 3.1 docs (`/docs`), API key auth, rate limiting, project/agent/telemetry/dataset/evaluation/experiment/replay endpoints, and seeded `dev:demo` server.
- **`@evalloom/web`:** Angular 22 (zoneless + Signals) operational dashboard with Overview KPIs, hierarchical Trace Explorer & Safe Replay panel, Evaluations & Regression Gates, Cloud-vs-Local Experiments workbench, Agent Registry, Projects & API Keys, and Playwright Chromium E2E suite.
