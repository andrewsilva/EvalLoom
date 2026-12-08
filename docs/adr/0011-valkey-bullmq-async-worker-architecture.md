# ADR-0011: Optional Valkey + BullMQ Async Worker Architecture

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

Small deterministic evaluations and quick benchmarks execute synchronously in milliseconds inside `apps/api`. However, large datasets, multi-variant cloud/local experiments, and LLM-as-a-judge runs can take tens of seconds or minutes and should not hold HTTP connections open or compete with low-latency telemetry ingestion.

## Decision

1. Add **Valkey 8** (`valkey/valkey:8-alpine`, BSD-licensed Redis-compatible server) to `docker-compose.yml` alongside PostgreSQL 18.
2. Create **`apps/worker`** (`@evalloom/worker`, tag `scope:worker`) running **BullMQ 6** over `ioredis` on queue `evalloom-jobs` (`EVALLOOM_JOBS_QUEUE`), consuming strictly validated Zod 4 payloads (`AsyncJobPayloadSchema`) via a pure, framework-agnostic `createJobProcessor()` function.
3. Keep queue infrastructure **strictly optional** in `apps/api`:
   - When `REDIS_URL` is configured, `apps/api` wires `BullMqJobQueue` with exponential backoff retries (`attempts: 3`) and exposes `POST /v1/projects/:projectId/experiments/async`, `POST /v1/projects/:projectId/evaluations/runs/async`, and project-isolated `GET /v1/projects/:projectId/jobs/:jobId`.
   - In `dev:demo` and functional HTTP tests, `InMemoryJobQueue` implements the exact same `AsyncJobQueue` interface without requiring external broker infrastructure.
4. Keep `@evalloom/core` completely unaware of BullMQ or Redis/Valkey.

## Consequences

- **Positive:** Seamless horizontal scale-out for heavy LLM experiments and judge evaluations while preserving zero-broker local development ergonomics and clean Clean Architecture boundaries.
- **Negative:** Running async jobs across multiple processes requires running both PostgreSQL and Valkey (provided out of the box via `docker compose up -d`).
