import type {
  CaptureMode,
  JsonObject,
  JsonValue,
  SideEffectHint,
  SpanKind,
  TokenUsage,
} from '@evalloom/contracts';

export interface SpanContext {
  readonly externalTraceId: string;
  readonly externalSpanId: string;
}

export interface SdkErrorContext {
  operation: 'flush' | 'registerAgent' | 'enqueue' | 'serialize';
  statusCode?: number;
  attempt?: number;
  droppedCount?: number;
}

export interface EvalLoomClientOptions {
  apiKey: string;
  endpoint?: string;
  agentName?: string;
  agentVersion?: string;
  captureMode?: CaptureMode;
  maxQueueSize?: number;
  batchSize?: number;
  flushIntervalMs?: number;
  requestTimeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  maxPayloadBytes?: number;
  defaultMetadata?: JsonObject;
  disabled?: boolean;
  fetch?: typeof globalThis.fetch;
  onError?: (error: Error, context: SdkErrorContext) => void;
}

export interface TraceOptions {
  name: string;
  externalTraceId?: string;
  agentName?: string;
  agentVersion?: string;
  input?: unknown;
  metadata?: JsonObject;
  attributes?: JsonObject;
}

export interface SpanOptions {
  name: string;
  kind?: SpanKind;
  provider?: string;
  model?: string;
  input?: unknown;
  attributes?: JsonObject;
  sideEffectHint?: SideEffectHint;
  retryCount?: number;
}

export interface LlmSpanOptions {
  name: string;
  provider: string;
  model: string;
  operationName?: string;
  input?: unknown;
  attributes?: JsonObject;
  retryCount?: number;
}

export interface ToolSpanOptions {
  name: string;
  toolName?: string;
  toolCallId?: string;
  sideEffectHint?: SideEffectHint;
  input?: unknown;
  attributes?: JsonObject;
  retryCount?: number;
}

export interface SpanHandle {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId: string | null;
  setInput(value: unknown): void;
  setOutput(value: unknown): void;
  setUsage(usage: Partial<TokenUsage>): void;
  setModel(model: string, provider?: string): void;
  setAttribute(key: string, value: JsonValue): void;
  setAttributes(attributes: JsonObject): void;
  setRetryCount(count: number): void;
  setSideEffectHint(hint: SideEffectHint): void;
  recordError(error: unknown, options?: { retryable?: boolean }): void;
}

export interface SdkStats {
  enqueued: number;
  flushed: number;
  dropped: number;
  failedBatches: number;
  queueSize: number;
}
