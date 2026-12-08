<p align="center">
  <img src="docs/assets/banner.svg" alt="EvalLoom — Open-Source AI Agent Evaluation, Observability & Safe Replay Platform" width="100%" />
</p>

# EvalLoom

[![CI](https://github.com/andrewsilva/EvalLoom/actions/workflows/ci.yml/badge.svg)](https://github.com/andrewsilva/EvalLoom/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0_strict-3178c6.svg)](tsconfig.base.json)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B_LTS-339933.svg)](package.json)

**Open-source evaluation, observability, experimentation, and safe replay platform for AI agents.**

EvalLoom is a vendor-neutral AI engineering platform built to trace, debug, evaluate, benchmark, and safely replay AI agents across cloud providers (**OpenAI, Anthropic, Google Gemini, DeepSeek, OpenAI-compatible**) and local models (**Ollama**) — built as a Clean Architecture monorepo with strict TypeScript contracts, OpenTelemetry GenAI (`gen_ai.*`) alignment, and privacy-by-design defaults.

> **Release:** `v0.1.0` — All 5 core roadmap phases implemented (Observability, Evaluation Engine, Multi-Provider Cloud-vs-Local Experiments, Deterministic Safe Replay, LLM-as-a-Judge & CI Regression Gate CLI). Track full engineering history in [docs/EVOLUTION.md](docs/EVOLUTION.md).

---

## Visual Walkthrough

### Live Multi-Provider End-to-End Demo

Recorded directly from EvalLoom running on **PostgreSQL 18 + Valkey 8** with real live API executions (**Claude Sonnet 5.5**, **DeepSeek Chat**, and **Gemini 3.5 Flash Lite**) — showing Operational Overview, Edge Redaction (`[REDACTED]`), Safe Replay blocking mutating tool side effects, Regression Gates (`PASS` vs `FAIL`), and the Experiment Comparison Matrix:

![EvalLoom Live Walkthrough](docs/assets/evalloom-demo.gif)

### Operational Overview & Live Telemetry

Real-time execution count, success rate, `P50 / P95 / P99` latency, token consumption, versioned USD cost (with `$0` tracking for local Ollama models), and tool call reliability:

![EvalLoom Operational Overview](docs/assets/overview.png)

### Hierarchical Trace Explorer, Edge Redaction & Safe Replay

Inspect nested `agent` / `llm` / `tool` span waterfalls, audit `[REDACTED]` PII & secret payloads, and deterministically replay a captured `claude-sonnet-5-5` trace on `deepseek-chat` while blocking `pagerduty.trigger_escalation` (`mutating`) using recorded fixtures:

![EvalLoom Trace Explorer and Safe Replay](docs/assets/trace-explorer-replay.png)

### Automated Evaluations & Regression Gates

Promote captured production traces or JSONL files into versioned datasets, run deterministic + pluggable `llm_judge` evaluators, and automatically block regressions against baselines (e.g. `claude-sonnet-5-5` baseline vs `gemini-3.5-flash-lite`):

![EvalLoom Evaluations and Regression Gates](docs/assets/evaluations-regression.png)

### Multi-Provider Cloud vs Local Experiment Workbench

Benchmark prompts and models side by side across Anthropic, DeepSeek, Google Gemini, OpenAI, and local Ollama (`LOCAL $0`), automatically highlighting Best Quality, Fastest, and Lowest Cost:

![EvalLoom Cloud vs Local Experiments](docs/assets/experiments-matrix.png)

---

## Core Engineering Principles

1. **OpenTelemetry GenAI (`gen_ai.*`) Alignment:** Standardized semantic attributes for models, tokens, agents, tools, and MCP metadata without vendor lock-in.
2. **Fail-Open SDK & Edge Privacy ([ADR-0006](docs/adr/0006-sdk-fail-open-and-edge-privacy-design.md)):** `@evalloom/sdk` propagates context via `AsyncLocalStorage`, redacts secrets/PII at the edge before leaving the host process, batches asynchronously with bounded retries, and **never crashes the monitored agent** on collector outages.
3. **Trace-to-Dataset & Deterministic Regression Gates ([ADR-0008](docs/adr/0008-deterministic-evaluation-engine-and-regression-gates.md)):** Turn real production traces into versioned regression suites evaluated by 7 reproducible deterministic evaluators + pluggable `llm_judge`, with a CI-ready `evalloom-gate` CLI.
4. **Vendor-Neutral Multi-Provider Abstraction ([ADR-0009](docs/adr/0009-vendor-neutral-provider-abstraction-and-experiment-runner.md)):** Zero heavy vendor SDK dependencies in `@evalloom/core`; native `fetch` adapters in `@evalloom/providers` for OpenAI, Anthropic, Gemini, DeepSeek, Ollama, and OpenAI-compatible servers.
5. **Deterministic Safe Replay ([ADR-0010](docs/adr/0010-deterministic-tool-replay-and-ci-regression-gates.md)):** Re-run captured LLM reasoning steps against alternative models while simulating all `tool` spans from recorded fixtures so `mutating`/`external` side effects never fire accidentally.

---

## Architecture Overview

EvalLoom is organized as a **Modular Monolith** inside an Nx 24 + pnpm monorepo with statically enforced ESLint module boundaries (`@nx/enforce-module-boundaries`):

```text
├── apps/
│   ├── api/                 # Fastify 5 HTTP API, Zod 4 validation, OpenAPI 3.1 (/docs)
│   ├── worker/              # Optional BullMQ + Valkey async worker for large evals & experiments
│   └── web/                 # Angular 22 (zoneless + Signals) operational dashboard + Playwright E2E
├── packages/
│   ├── contracts/           # Zod 4 schemas, shared types, gen_ai.* semantics
│   ├── evaluations/         # Pure deterministic evaluators, JSONL parser, llm_judge & regression comparator
│   ├── providers/           # Native fetch adapters: OpenAI, Anthropic, Gemini, DeepSeek, Ollama
│   ├── core/                # Zero-infra domain services, ports, redaction, pricing, span trees, replay
│   ├── persistence/         # Drizzle ORM + PostgreSQL 18 migrations (0000–0002) & repositories
│   └── sdk/                 # Fail-open TypeScript SDK (@evalloom/sdk) + CI gate CLI (evalloom-gate)
├── examples/
│   ├── basic-agent/         # Executable hybrid cloud/local instrumented agent example
│   └── multi-provider-agent/ # Live multi-provider benchmark, LLM-as-a-judge, CI gate & Safe Replay suite
├── benchmarks/
│   ├── sdk-overhead.mts     # Reproducible @evalloom/sdk micro-benchmark
│   └── multi-provider-study.md # Live Claude Sonnet 5.5 vs DeepSeek Chat vs Gemini 3.5 Flash Lite report
└── docs/
    ├── architecture/        # Architecture diagrams & domain model
    ├── adr/                 # Architecture Decision Records (ADR-0001 through ADR-0011)
    └── EVOLUTION.md         # Milestone-by-milestone engineering & verification log
```

See [docs/architecture/overview.md](docs/architecture/overview.md) and [docs/adr/README.md](docs/adr/README.md) for all architecture decisions and trade-offs.

---

## Quickstart

### Prerequisites

- **Node.js** `>=22.22.3` (v22+ LTS)
- **pnpm** `10.x` (via `corepack pnpm` or `corepack enable`)
- **Docker** (optional — only needed for persistent PostgreSQL mode)

### Option A — One-Command Full Stack via Docker (Recommended)

Launch **PostgreSQL 18 + Valkey 8 + Fastify API (auto-migrated) + BullMQ Worker + Angular 22 Dashboard** in a single command (no local Node.js or pnpm required):

```bash
cp .env.example .env
docker compose --profile app up --build
```

Then open:

- **Dashboard:** `http://localhost:4200`
- **OpenAPI 3.1 Docs:** `http://localhost:3100/docs`

### Option B — Instant Seeded Visual Demo (No Docker Required)

Run the real Fastify 5 API + real `@evalloom/core` domain services pre-seeded with traces, datasets, baselines, and cloud-vs-local experiments:

```bash
# 1. Install dependencies & build packages
pnpm install
pnpm build

# 2. Terminal 1 — Start the seeded demo API (OpenAPI UI at http://localhost:3100/docs)
pnpm --filter @evalloom/api dev:demo

# 3. Terminal 2 — Start the Angular 22 dashboard (http://localhost:4200)
pnpm --filter @evalloom/web serve

# 4. Terminal 3 (optional) — Send live telemetry from the example agent
EVALLOOM_ENDPOINT=http://localhost:3100 \
EVALLOOM_API_KEY=<key printed in Terminal 1> \
pnpm --filter @evalloom/example-basic-agent start
```

### Option C — Local Development Stack (Docker Infra + Hot Reload)

```bash
cp .env.example .env
docker compose up -d
pnpm install
pnpm --filter @evalloom/persistence db:migrate
pnpm --filter @evalloom/api dev
pnpm --filter @evalloom/worker dev   # Optional: processes /async experiment & eval jobs
pnpm --filter @evalloom/web serve
```

---

## CI/CD Regression Gate CLI

Block pull requests or deployments automatically when a candidate evaluation run regresses in pass rate, latency, or cost:

```bash
evalloom-gate \
  --endpoint http://localhost:3100 \
  --project <project-uuid> \
  --baseline <baseline-run-uuid> \
  --candidate <candidate-run-uuid> \
  --max-pass-rate-drop 0.02 \
  --max-latency-increase 0.25 \
  --max-cost-increase 0.25
```

Exit codes: `0` = all gates passed, `1` = regression detected, `2` = configuration/transport error.

Or drop the reusable **GitHub Action** (`action.yml`) straight into your PR workflow:

```yaml
- name: EvalLoom Regression Gate
  uses: andrewsilva/EvalLoom@v0.1.0
  with:
    endpoint: ${{ secrets.EVALLOOM_ENDPOINT }}
    project-id: ${{ secrets.EVALLOOM_PROJECT_ID }}
    baseline-run-id: ${{ env.BASELINE_RUN_ID }}
    candidate-run-id: ${{ env.CANDIDATE_RUN_ID }}
    max-pass-rate-drop: '0.02'
    max-latency-increase: '0.25'
    max-cost-increase: '0.25'
```

---

## Verification & Measured Benchmarks

```bash
pnpm build             # Build all 9 workspace projects
pnpm typecheck         # TypeScript 6.0 strict typechecking
pnpm lint              # ESLint 10 + @nx/enforce-module-boundaries
pnpm test              # 40 unit & functional tests across 9 projects (Vitest 5)
pnpm e2e               # Playwright Chromium vertical E2E (isolated ports 3109/4209)
pnpm bench:sdk         # Reproducible SDK overhead benchmark
DATABASE_URL=postgresql://evalloom:evalloom_dev_password@localhost:5432/evalloom pnpm test:integration
```

### Live Multi-Provider Benchmark Study (`Live Benchmark 175948`)

Executed live against real commercial APIs over 8 enterprise incident-triage cases (`40` evaluator checks per provider: `exact_match` x2, `json_schema`, `latency_threshold`, and `llm_judge` powered by `claude-sonnet-5-5`) persisted in PostgreSQL 18. Full methodology, Safe Replay numbers (`-78.4%` cost with `1` mutating PagerDuty side effect blocked), and limitations are documented in [benchmarks/multi-provider-study.md](benchmarks/multi-provider-study.md).

| Variant                        | Provider      |  Pass Rate | Avg Score |  Avg Latency | Tokens (In / Out) | Total Cost (USD) | Errors | CI Gate (`evalloom-gate`)                      |
| ------------------------------ | ------------- | ---------: | --------: | -----------: | ----------------: | ---------------: | -----: | ---------------------------------------------- |
| `anthropic-claude-sonnet-5-5`  | Anthropic     | **100.0%** |     99.2% |     1,163 ms |       3,267 / 527 |      `$0.011804` |      0 | Baseline                                       |
| `deepseek-deepseek-chat`       | DeepSeek      | **100.0%** | **99.3%** | **1,098 ms** |       2,225 / 285 |  **`$0.000709`** |      0 | **PASS** (`-94.0%` cost, `-5.5%` latency)      |
| `gemini-gemini-3.5-flash-lite` | Google Gemini |      75.0% |     79.0% |    11,744 ms |       1,794 / 245 |      `$0.000209` |      1 | **FAIL** (`pass_rate`, `avg_score`, `latency`) |

Reproduce with your own keys in `.env`:

```bash
pnpm --filter @evalloom/example-multi-provider-agent start
```

### Measured `@evalloom/sdk` Overhead (`pnpm bench:sdk`)

| Metric                                                | Measured Result                                                                                                  |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Environment                                           | Node `v22.23.1` · `win32 x64` · AMD Ryzen 5 7600 6-Core                                                          |
| Workload                                              | `2,000` `llmSpan` calls (`captureMode=redacted` with secret/PII redaction, `AsyncLocalStorage`, `batchSize=200`) |
| Uninstrumented baseline                               | `0.55 ms`                                                                                                        |
| SDK enqueue + edge redaction overhead                 | **`29.2 µs / span`** (`58.99 ms` total)                                                                          |
| End-to-end throughput (with 10 loopback HTTP batches) | **`9,484 spans / sec`** (`210.88 ms`, `0` dropped, `0` failed, `+9.18 MB` heap delta)                            |
| Limitations                                           | Measured against a loopback HTTP collector without PostgreSQL write latency, on a single Node.js event loop.     |

---

## Contributing & Security

Contributions are welcome! Please review [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md) before opening a pull request.

## License

Licensed under the [Apache License 2.0](LICENSE).
