# ADR-0010: Deterministic Tool-Call Replay, LLM-as-a-Judge, and CI Regression Gates

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

In production AI engineering, two critical workflows determine whether an observability and evaluation platform is genuinely safe and actionable:

1. **Debugging & Replaying Agent Traces Safely:** Engineers need to test prompt or model swaps (e.g., migrating an agent trace from OpenAI `gpt-4o-mini` to local Ollama `llama3.2`) on real captured traces without re-triggering external side effects (`mutating` or `external` tool calls such as issuing refunds, sending emails, or mutating helpdesk records).
2. **Automated CI/CD Quality Gates:** Teams need a lightweight, exit-code-driven CLI (`evalloom-gate`) that blocks CI pipelines when a candidate evaluation run regresses beyond configured pass-rate, latency, or cost thresholds — alongside optional LLM-as-a-judge evaluators for open-ended rubrics.

## Decision

1. Implement **`ReplayService`** in `@evalloom/core` (`POST /v1/projects/:projectId/traces/:traceId/replay`) operating strictly in `simulated_tools` mode by default:
   - Every captured `tool` span is converted into a `SimulatedToolFixture` from recorded inputs/outputs; `mutating` and `external` tools are never live-executed and are explicitly counted in `sideEffectsBlocked`.
   - Captured `llm` spans are replayed through `LlmExecutionPort` on the target provider/model with recorded tool fixtures injected as context, returning per-step output diffs, latency deltas, and USD cost deltas.
2. Add pluggable **`llm_judge`** support to `@evalloom/evaluations` (`evaluateWithLlmJudge`) via a pure `LlmJudgeCompleter` port, enforcing structured JSON verdicts (`{ score, passed, reason }`) with safe fallback on malformed model outputs.
3. Ship **`evalloom-gate`** (`packages/sdk/src/cli-gate.ts`, `runRegressionGate`) inside `@evalloom/sdk`, returning exit code `0` on pass, `1` on regression, and `2` on usage/transport error.
4. Provide a reproducible micro-benchmark (`benchmarks/sdk-overhead.mts`, `pnpm bench:sdk`) reporting environment, methodology, and explicit limitations.

## Consequences

- **Positive:** Zero risk of unintended production side effects during trace replay; end-to-end observability -> dataset -> evaluation -> experiment -> replay -> CI gate loop is complete with strict Clean Architecture boundaries.
- **Negative:** Full live-tool replay (for idempotent read-only tools) requires explicit opt-in and sandboxing in a future release.
