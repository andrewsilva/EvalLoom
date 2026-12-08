# ADR-0003: Backend Framework and Data Access

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

`apps/api` serves two distinct workloads: high-frequency telemetry batch ingestion (`POST /v1/ingest/batch`) and analytical dashboard queries (trace trees, latency percentiles `P50`/`P95`/`P99`, token and cost aggregations). We evaluated **Fastify v5** vs. **NestJS v12** for the HTTP layer, and **Drizzle ORM** vs. **Prisma v7** for PostgreSQL persistence.

## Decision

1. Adopt **Fastify v5** with **Zod v4** type providers and generated **OpenAPI** documentation (`/docs`) for `apps/api`.
2. Adopt **Drizzle ORM** over `pg` (`node-postgres`) in `packages/persistence` with explicit SQL migrations.
3. Keep all Fastify and Drizzle types strictly inside `apps/api` and `packages/persistence`; `packages/core` depends only on repository interfaces (ports).

## Consequences

- **Positive:** Low HTTP overhead for telemetry ingestion; native SQL expressiveness in Drizzle for batch upserts, `percentile_cont`, JSONB projections, and analytical aggregations without heavy query-engine runtime overhead; clean manual dependency injection keeps Clean Architecture boundaries transparent.
- **Negative:** Less built-in scaffolding than NestJS; team conventions for route registration, error mapping, and DI composition must be documented and kept consistent.
