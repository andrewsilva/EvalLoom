# ADR-0006: SDK Fail-Open and Edge Privacy Design

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Observability SDKs run inside production AI agents. If the telemetry backend becomes slow, unreachable, or returns errors, the SDK must never crash or materially degrade the monitored agent. Furthermore, agent prompts and tool outputs frequently contain API keys, auth headers, or PII that should not leave the host process unprotected.

## Decision

1. Design `@evalloom/sdk` with a **strict fail-open guarantee**:
   - In-memory bounded ring buffer (configurable `maxQueueSize`, dropping oldest events on overflow).
   - Asynchronous batched HTTP flushing with short configurable request timeouts and bounded exponential backoff retries.
   - All internal SDK operations catch and route errors to an optional `onError` hook rather than throwing into host application code.
2. Apply **default edge redaction** before transmission, masking sensitive keys (`authorization`, `apiKey`, `token`, `password`, `secret`, `cookie`) and known credential formats (`Bearer ...`, `sk-...`, JWTs), configurable via `captureMode` (`metadata_only` | `redacted` | `full`).
3. Enforce **defense-in-depth server-side redaction** in `packages/core` according to each project's configured `captureMode`.
4. Use Node.js `AsyncLocalStorage` for automatic parent-child span propagation across async boundaries without global monkey-patching.

## Consequences

- **Positive:** Safe adoption in production workloads; strong enterprise privacy posture; zero risk of telemetry outages causing agent outages.
- **Negative:** Under prolonged collector outages, buffered spans beyond `maxQueueSize` are intentionally dropped (availability of the host agent takes precedence over telemetry completeness).
