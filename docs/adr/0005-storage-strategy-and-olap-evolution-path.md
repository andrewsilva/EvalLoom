# ADR-0005: Storage Strategy and OLAP Evolution Path

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Industry experience (including Langfuse's v1/v2 → v3 migration) demonstrates that storing high-volume agent traces with large prompt/tool payloads exclusively in a row-oriented OLTP database like PostgreSQL eventually causes table bloat, IOPS saturation, and slow analytical dashboard queries. However, introducing ClickHouse and S3 object storage in `v0.1` would severely complicate local development and self-hosting.

## Decision

1. Use **PostgreSQL** as the sole datastore for MVP `v0.1`.
2. Separate query-critical scalar metrics (`status`, `started_at`, `duration_ms`, `input_tokens`, `output_tokens`, `estimated_cost_usd`, `provider`, `model`) into dedicated indexed columns while keeping optional payload fields (`input_payload`, `output_payload`, `attributes`) bounded in size and omitted from list/aggregation queries.
3. Isolate all trace/span reads and writes behind the `TelemetryRepository` port in `packages/core`.

## Consequences

- **Positive:** Fast, minimal setup for individual engineers and CI; clean architectural seam to swap or dual-write telemetry to ClickHouse + Object Storage in Phase 5 without touching domain logic, SDK, or UI contracts.
- **Negative:** Very high sustained ingestion volumes (millions of spans/day) are outside the target envelope of the single-node PostgreSQL `v0.1` deployment and will require the OLAP adapter.
