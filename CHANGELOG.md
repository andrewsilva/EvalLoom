# Changelog

All notable changes to **EvalLoom** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Project governance baseline (`LICENSE` Apache 2.0, `README.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, GitHub templates).
- Initial architecture documentation and ADRs (`docs/adr/0001`–`0007`).
- Nx 24 monorepo with pnpm workspaces, TypeScript 6.0 strict mode, ESLint module boundary enforcement, Vitest 5, and GitHub Actions CI.
- Local PostgreSQL 18 infrastructure via Docker Compose and `.env.example`.
- `@evalloom/contracts` package with Zod 4 schemas aligned to OpenTelemetry GenAI (`gen_ai.*`) semantic conventions.
- `@evalloom/core` domain package with Clean Architecture ports, API key SHA-256 hashing, recursive secret/PII redaction, versioned model pricing, span tree reconstruction, and use cases.
- `@evalloom/persistence` package with Drizzle ORM PostgreSQL schema, SQL migration runner, idempotent batch ingestion, SQL percentile metrics, and integration test suite.
- `@evalloom/api` Fastify 5 HTTP service with Zod 4 validation, OpenAPI 3.1 docs (`/docs`), API key authentication, rate limiting, project/agent/telemetry/metrics endpoints, and functional HTTP test suite.
- `@evalloom/sdk` fail-open TypeScript instrumentation SDK with `AsyncLocalStorage` context propagation, edge secret/PII redaction, bounded batching with exponential backoff retries, OTel GenAI (`gen_ai.*`) helpers, and functional HTTP test suite.
- `examples/basic-agent` executable multi-step instrumented agent demonstrating hybrid cloud/local LLM spans, tool spans, and error capture.
- `@evalloom/web` Angular 22 (zoneless + Signals) operational dashboard with KPI overview, model/agent performance breakdowns, filterable trace explorer, hierarchical span waterfall & payload inspector, agent registry, project/API key management, and Playwright Chromium E2E test suite.
- Local seeded demo API entrypoint (`@evalloom/api` `dev:demo`) for instant visual walkthroughs and E2E verification.
- `@evalloom/evaluations` deterministic evaluation engine (`exact_match`, `contains`, `regex`, `json_schema`, `tool_call_accuracy`, `latency_threshold`, `cost_threshold`), JSONL dataset parser, and baseline-vs-candidate regression comparator ([ADR-0008](docs/adr/0008-deterministic-evaluation-engine-and-regression-gates.md)).
- PostgreSQL migration `0001_evaluations_schema.sql`, `EvaluationService`, `/datasets` + `/evaluations` REST endpoints, and **Evaluations & Regression Gates** dashboard view in `@evalloom/web`.
- `@evalloom/providers` vendor-neutral LLM provider abstraction (OpenAI, Anthropic, Google Gemini, DeepSeek, local Ollama, and OpenAI-compatible endpoints) over native `fetch` ([ADR-0009](docs/adr/0009-vendor-neutral-provider-abstraction-and-experiment-runner.md)).
- PostgreSQL migration `0002_experiments_schema.sql`, `ExperimentService`, `/v1/providers` + `/v1/projects/:projectId/experiments` APIs, and **Cloud vs Local Experiments** workbench in `@evalloom/web`.
- Deterministic Safe Trace Replay (`ReplayService`, `POST /v1/projects/:projectId/traces/:traceId/replay`, and Trace Explorer **Safe Replay** UI) simulating recorded tool fixtures and blocking `mutating`/`external` side effects ([ADR-0010](docs/adr/0010-deterministic-tool-replay-and-ci-regression-gates.md)).
- Pluggable `llm_judge` evaluator (`evaluateWithLlmJudge`) in `@evalloom/evaluations` wired into `EvaluationService`.
- CI/CD regression gate CLI (`evalloom-gate` / `runRegressionGate`) in `@evalloom/sdk` and reproducible SDK overhead benchmark (`benchmarks/sdk-overhead.mts`, `pnpm bench:sdk`).
- Engineering evolution tracker in `docs/EVOLUTION.md`.
