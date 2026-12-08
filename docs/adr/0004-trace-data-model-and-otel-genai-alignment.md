# ADR-0004: Trace Data Model and OTel GenAI Alignment

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

AI observability platforms diverge widely in proprietary schemas, creating vendor lock-in. Meanwhile, the OpenTelemetry community has converged on **GenAI Semantic Conventions (`gen_ai.*`)** covering model calls, agent loops, tool execution, and Model Context Protocol (MCP) interactions.

## Decision

1. Limit the MVP domain model to **five core entities**: `Project`, `ApiKey`, `Agent`, `Trace`, and `Span`.
2. Unify root agent execution with `Trace` in `v0.1` (avoiding redundant 1:1 `Execution`/`Trace` tables until multi-trace sessions or experiments require grouping).
3. Model tool invocations as first-class `Span` records with `kind = 'tool'` and structured `attributes` / `inputPayload` / `outputPayload` rather than a separate MVP table, enabling unified hierarchical tree rendering and future fixture-based replay.
4. Align span attributes with OpenTelemetry GenAI semantic conventions (`gen_ai.system`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.operation.name`, etc.) while keeping top-level indexed columns for query-critical metrics (`provider`, `model`, `duration_ms`, `input_tokens`, `output_tokens`, `estimated_cost_usd`).
5. Make batch ingestion idempotent on `(project_id, external_trace_id)` and `(trace_id, external_span_id)` so SDK retries never duplicate records.

## Consequences

- **Positive:** Simpler joins for trace waterfalls; straightforward path to adding an OTLP/HTTP ingestion endpoint in Phase 2/3 without redesigning storage; preserves raw token counts independently from versioned cost calculations.
- **Negative:** Tool-specific queries filter on `kind = 'tool'` and indexed JSONB/column attributes; if tool analytics become a hotspot later, a dedicated projection or OLAP table can be added without breaking the ingestion contract.
