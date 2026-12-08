# ADR-0008: Deterministic Evaluation Engine and Trace-to-Dataset Regression Gates

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

In Phase 3, EvalLoom adds automated evaluation capabilities (datasets, evaluators, baselines, and regression comparison). A key design tension is whether to couple the initial evaluation engine to LLM-as-a-judge providers and asynchronous worker queues (Valkey + BullMQ) immediately, or separate deterministic evaluation logic from provider-dependent and async execution layers.

## Decision

1. Introduce **`@evalloom/evaluations`** (`packages/evaluations`, tag `scope:evaluations`) as a zero-infrastructure pure TypeScript package depending only on `@evalloom/contracts`.
2. Ship **7 deterministic, reproducible evaluators** first (`exact_match`, `contains`, `regex`, `json_schema`, `tool_call_accuracy`, `latency_threshold`, `cost_threshold`), each recording an explicit `evaluatorVersion` and structured `reason`/`details`.
3. Provide first-class **Trace-to-Dataset promotion** (`POST /v1/projects/:projectId/datasets/:datasetId/from-traces`) and **JSON/JSONL import** so production traces and failures directly become versioned regression suites.
4. Implement **baseline promotion and multi-metric regression gates** (`pass_rate`, `avg_score`, `latency`, `cost` + per-evaluator deltas) ready for both dashboard inspection and CI/CD gating.
5. Defer **LLM-as-a-judge** and **Valkey/BullMQ async workers** to Phase 4 alongside Provider Abstraction (`packages/providers`), keeping domain evaluation rules decoupled from LLM provider SDKs.

## Consequences

- **Positive:** 100% deterministic, fast, zero-cost evaluation runs that work identically in local dev, CI, and production; clean Clean Architecture separation (`contracts` -> `evaluations` -> `core` -> `persistence`/`api`).
- **Negative:** Semantic similarity and LLM-as-a-judge evaluators require the upcoming `@evalloom/providers` layer before being added as pluggable async evaluators.
