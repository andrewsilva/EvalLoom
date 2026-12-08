# @evalloom/contracts

Shared Zod 4 schemas, TypeScript domain types, and OpenTelemetry GenAI (`gen_ai.*` / `mcp.*`) semantic constants for [EvalLoom](https://github.com/andrewsilva/EvalLoom).

## Install

```bash
npm install @evalloom/contracts
# or
pnpm add @evalloom/contracts
```

## What's Included

- **Telemetry & Span Contracts:** `TraceRecordSchema`, `SpanRecordSchema`, `IngestBatchRequestSchema`, `GEN_AI_ATTRIBUTES`, `MCP_ATTRIBUTES`
- **Evaluation & Regression Contracts:** `DatasetSchema`, `EvaluatorConfigSchema`, `EvaluationRunSchema`, `RegressionComparisonSchema`
- **Multi-Provider & Experiment Contracts:** `ProviderKindSchema`, `ExperimentSummarySchema`, `ExperimentDetailSchema`
- **Safe Replay & Async Job Contracts:** `ReplayTraceInputSchema`, `TraceReplayResultSchema`, `AsyncJobPayloadSchema`

## License

Apache-2.0 — see [EvalLoom](https://github.com/andrewsilva/EvalLoom).
