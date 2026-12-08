# ADR-0009: Vendor-Neutral LLM Provider Abstraction and Experiment Runner

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

In Phase 4, EvalLoom enables running comparative experiments across commercial cloud providers (OpenAI, Anthropic, Google Gemini, DeepSeek) and local models (Ollama, OpenAI-compatible servers) on the same versioned datasets. Pulling multiple official vendor SDKs into `@evalloom/core` would bloat dependencies, couple domain logic to vendor-specific request/response types, and complicate deterministic testing.

## Decision

1. Create **`@evalloom/providers`** (`packages/providers`, tag `scope:providers`) depending only on `@evalloom/contracts`.
2. Implement thin, strongly typed HTTP adapters directly over Node.js native `fetch` + `AbortSignal.timeout`:
   - `OpenAiCompatibleAdapter` (OpenAI, DeepSeek, and custom OpenAI-compatible endpoints)
   - `AnthropicAdapter` (Anthropic Messages API)
   - `GeminiAdapter` (Google Gemini `generateContent` API)
   - `OllamaAdapter` (local Ollama `/api/chat` + `/api/tags`, cost `$0`)
3. Keep `@evalloom/core` (`ExperimentService`) 100% decoupled via `LlmExecutionPort`. Only `apps/api` wires `createDefaultProviderRegistry()` at the composition root.
4. Persist every experiment variant as a first-class linked `EvaluationRun` in PostgreSQL (`0002_experiments_schema.sql`), automatically computing quality, latency, and cost highlights (`bestQualityVariant`, `fastestVariant`, `lowestCostVariant`).
5. Never expose provider API keys via `/v1/providers` or persist them in experiment configs, traces, or logs.

## Consequences

- **Positive:** Zero vendor SDK lock-in or transitive dependency bloat; real wire-level HTTP tests run in milliseconds over loopback sockets; cloud-vs-local comparisons share the exact same evaluation and regression-gate pipeline.
- **Negative:** Streaming responses and advanced provider-specific features (e.g., batch files APIs) must be added incrementally to each adapter when required.
