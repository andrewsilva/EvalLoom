# ADR-0002: Modular Monolith and MVP Scope Cut

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The full product vision includes observability, evaluations, datasets, multi-provider experimentation, regression testing, and deterministic replay. Implementing asynchronous worker infrastructure (Valkey/Redis + BullMQ + `apps/worker`) and empty placeholder packages (`providers`, `evaluations`, `ui`, `configuration`) before the first vertical observability flow works introduces unnecessary operational complexity and slows feedback loops.

## Decision

1. Build EvalLoom initially as a **Modular Monolith** with strict internal boundaries rather than premature microservices.
2. Restrict the MVP (`v0.1`) workspace strictly to packages with active responsibilities: `apps/api`, `apps/web`, `packages/contracts`, `packages/core`, `packages/persistence`, `packages/sdk`, and `examples/basic-agent`.
3. Defer **Valkey/Redis + BullMQ + `apps/worker`** to **Phase 3 (Evaluation)** (or earlier only if ingestion load testing demonstrates a concrete bottleneck). In `v0.1`, `POST /v1/ingest/batch` validates, redacts, computes estimated costs, and persists batches directly via the `TelemetryRepository` port.

## Consequences

- **Positive:** Single-command local setup (`docker compose up -d` with PostgreSQL only), deterministic end-to-end tests without queue flakiness, zero speculative boilerplate.
- **Negative:** Peak ingestion burst absorption in `v0.1` is bounded by PostgreSQL write latency; introducing async buffering in Phase 3 requires implementing a queue-backed ingestion adapter behind the existing application boundary.
