export { EvalLoomClient, createEvalLoomClient } from './client.js';
export {
  normalizeEdgeError,
  redactEdgeString,
  sanitizeEdgeObject,
  sanitizeEdgePayload,
} from './edge-redactor.js';
export { formatRegressionGateReport, runRegressionGate } from './regression-gate.js';
export type { RegressionGateOptions, RegressionGateOutcome } from './regression-gate.js';
export type {
  EvalLoomClientOptions,
  LlmSpanOptions,
  SdkErrorContext,
  SdkStats,
  SpanContext,
  SpanHandle,
  SpanOptions,
  ToolSpanOptions,
  TraceOptions,
} from './types.js';
