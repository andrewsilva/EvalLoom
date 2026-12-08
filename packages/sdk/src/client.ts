import crypto from 'node:crypto';
import {
  GEN_AI_ATTRIBUTES,
  type Agent,
  type CaptureMode,
  type IngestSpan,
  type JsonObject,
  type JsonValue,
  type RegisterAgentInput,
  type SideEffectHint,
  type SpanError,
  type SpanKind,
  type TokenUsage,
} from '@evalloom/contracts';
import { BatchTransport } from './batch-transport.js';
import { SpanContextStore } from './context.js';
import { normalizeEdgeError, sanitizeEdgeObject, sanitizeEdgePayload } from './edge-redactor.js';
import type {
  EvalLoomClientOptions,
  LlmSpanOptions,
  SdkErrorContext,
  SdkStats,
  SpanHandle,
  SpanOptions,
  ToolSpanOptions,
  TraceOptions,
} from './types.js';

const DEFAULT_ENDPOINT = 'http://localhost:3100';
const DEFAULT_CAPTURE_MODE: CaptureMode = 'redacted';
const DEFAULT_MAX_QUEUE_SIZE = 1000;
const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_FLUSH_INTERVAL_MS = 2000;
const DEFAULT_REQUEST_TIMEOUT_MS = 3000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BASE_DELAY_MS = 150;
const DEFAULT_MAX_PAYLOAD_BYTES = 64 * 1024;

interface MutableSpanState {
  externalTraceId: string;
  externalSpanId: string;
  parentSpanId: string | null;
  agentName?: string;
  agentVersion?: string;
  name: string;
  kind: SpanKind;
  provider?: string;
  model?: string;
  startedAtMs: number;
  retryCount: number;
  usage?: TokenUsage;
  attributes: JsonObject;
  input?: unknown;
  output?: unknown;
  error?: SpanError;
  sideEffectHint?: SideEffectHint;
  traceMetadata?: JsonObject;
}

export class EvalLoomClient {
  private readonly endpoint: string;
  private readonly apiKey: string;
  private readonly agentName?: string;
  private readonly agentVersion?: string;
  private readonly captureMode: CaptureMode;
  private readonly maxPayloadBytes: number;
  private readonly requestTimeoutMs: number;
  private readonly defaultMetadata: JsonObject;
  private readonly disabled: boolean;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly onError?: (error: Error, context: SdkErrorContext) => void;
  private readonly contextStore = new SpanContextStore();
  private readonly transport: BatchTransport;

  constructor(options: EvalLoomClientOptions) {
    this.endpoint = (options.endpoint ?? DEFAULT_ENDPOINT).replace(/\/+$/, '');
    this.apiKey = options.apiKey.trim();
    this.agentName = options.agentName;
    this.agentVersion = options.agentVersion;
    this.captureMode = options.captureMode ?? DEFAULT_CAPTURE_MODE;
    this.maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.defaultMetadata = options.defaultMetadata ?? {};
    this.disabled = options.disabled ?? this.apiKey.length === 0;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.onError = options.onError;

    const batchSize = Math.max(1, Math.min(500, options.batchSize ?? DEFAULT_BATCH_SIZE));
    const maxQueueSize = Math.max(batchSize, options.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE);

    this.transport = new BatchTransport({
      endpoint: this.endpoint,
      apiKey: this.apiKey,
      maxQueueSize,
      batchSize,
      flushIntervalMs: options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS,
      requestTimeoutMs: this.requestTimeoutMs,
      maxRetries: Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES),
      retryBaseDelayMs: Math.max(1, options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS),
      disabled: this.disabled,
      fetchImpl: this.fetchImpl,
      onError: this.onError,
    });
  }

  async trace<T>(options: TraceOptions, fn: (span: SpanHandle) => Promise<T> | T): Promise<T> {
    const externalTraceId = options.externalTraceId ?? crypto.randomUUID();
    const externalSpanId = crypto.randomUUID();
    const agentName = options.agentName ?? this.agentName;
    const agentVersion = options.agentVersion ?? this.agentVersion;

    const attributes: JsonObject = {
      ...(agentName ? { [GEN_AI_ATTRIBUTES.AGENT_NAME]: agentName } : {}),
      ...options.attributes,
    };

    const traceMetadata: JsonObject = {
      ...this.defaultMetadata,
      ...options.metadata,
    };

    const state: MutableSpanState = {
      externalTraceId,
      externalSpanId,
      parentSpanId: null,
      agentName,
      agentVersion,
      name: options.name,
      kind: 'agent',
      startedAtMs: Date.now(),
      retryCount: 0,
      attributes,
      input: options.input,
      traceMetadata: Object.keys(traceMetadata).length > 0 ? traceMetadata : undefined,
    };

    return this.executeInContext(state, fn);
  }

  async span<T>(options: SpanOptions, fn: (span: SpanHandle) => Promise<T> | T): Promise<T> {
    const parent = this.contextStore.getCurrent();
    const externalTraceId = parent?.externalTraceId ?? crypto.randomUUID();
    const externalSpanId = crypto.randomUUID();

    const state: MutableSpanState = {
      externalTraceId,
      externalSpanId,
      parentSpanId: parent?.externalSpanId ?? null,
      agentName: this.agentName,
      agentVersion: this.agentVersion,
      name: options.name,
      kind: options.kind ?? 'custom',
      provider: options.provider,
      model: options.model,
      startedAtMs: Date.now(),
      retryCount: options.retryCount ?? 0,
      attributes: { ...options.attributes },
      input: options.input,
      sideEffectHint: options.sideEffectHint,
      traceMetadata:
        !parent && Object.keys(this.defaultMetadata).length > 0
          ? { ...this.defaultMetadata }
          : undefined,
    };

    return this.executeInContext(state, fn);
  }

  async llmSpan<T>(options: LlmSpanOptions, fn: (span: SpanHandle) => Promise<T> | T): Promise<T> {
    const attributes: JsonObject = {
      [GEN_AI_ATTRIBUTES.SYSTEM]: options.provider,
      [GEN_AI_ATTRIBUTES.REQUEST_MODEL]: options.model,
      ...(options.operationName
        ? { [GEN_AI_ATTRIBUTES.OPERATION_NAME]: options.operationName }
        : { [GEN_AI_ATTRIBUTES.OPERATION_NAME]: 'chat' }),
      ...options.attributes,
    };

    return this.span(
      {
        name: options.name,
        kind: 'llm',
        provider: options.provider,
        model: options.model,
        input: options.input,
        attributes,
        retryCount: options.retryCount,
      },
      fn
    );
  }

  async toolSpan<T>(
    options: ToolSpanOptions,
    fn: (span: SpanHandle) => Promise<T> | T
  ): Promise<T> {
    const attributes: JsonObject = {
      [GEN_AI_ATTRIBUTES.TOOL_NAME]: options.toolName ?? options.name,
      ...(options.toolCallId ? { [GEN_AI_ATTRIBUTES.TOOL_CALL_ID]: options.toolCallId } : {}),
      ...options.attributes,
    };

    return this.span(
      {
        name: options.name,
        kind: 'tool',
        input: options.input,
        attributes,
        sideEffectHint: options.sideEffectHint,
        retryCount: options.retryCount,
      },
      fn
    );
  }

  async registerAgent(
    input: Partial<RegisterAgentInput> & { name: string }
  ): Promise<Agent | null> {
    if (this.disabled || !this.apiKey) {
      return null;
    }

    try {
      const response = await this.fetchImpl(`${this.endpoint}/v1/agents`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      });

      if (!response.ok) {
        this.reportError(new Error(`Agent registration failed with HTTP ${response.status}`), {
          operation: 'registerAgent',
          statusCode: response.status,
        });
        return null;
      }

      return (await response.json()) as Agent;
    } catch (err) {
      this.reportError(err instanceof Error ? err : new Error(String(err)), {
        operation: 'registerAgent',
      });
      return null;
    }
  }

  async flush(): Promise<void> {
    await this.transport.flush();
  }

  async shutdown(): Promise<void> {
    await this.transport.shutdown();
  }

  getStats(): SdkStats {
    return this.transport.getStats();
  }

  private async executeInContext<T>(
    state: MutableSpanState,
    fn: (span: SpanHandle) => Promise<T> | T
  ): Promise<T> {
    const handle = this.createHandle(state);

    return this.contextStore.runWith(
      {
        externalTraceId: state.externalTraceId,
        externalSpanId: state.externalSpanId,
      },
      async () => {
        try {
          return await fn(handle);
        } catch (err) {
          if (!state.error) {
            state.error = normalizeEdgeError(err, this.captureMode);
          }
          throw err;
        } finally {
          this.finalizeAndEnqueue(state);
        }
      }
    );
  }

  private createHandle(state: MutableSpanState): SpanHandle {
    const captureMode = this.captureMode;

    return {
      traceId: state.externalTraceId,
      spanId: state.externalSpanId,
      parentSpanId: state.parentSpanId,
      setInput(value: unknown) {
        state.input = value;
      },
      setOutput(value: unknown) {
        state.output = value;
      },
      setUsage(usage: Partial<TokenUsage>) {
        state.usage = {
          inputTokens: Math.max(0, Math.trunc(usage.inputTokens ?? state.usage?.inputTokens ?? 0)),
          outputTokens: Math.max(
            0,
            Math.trunc(usage.outputTokens ?? state.usage?.outputTokens ?? 0)
          ),
          cachedInputTokens: Math.max(
            0,
            Math.trunc(usage.cachedInputTokens ?? state.usage?.cachedInputTokens ?? 0)
          ),
        };
      },
      setModel(model: string, provider?: string) {
        state.model = model;
        state.attributes[GEN_AI_ATTRIBUTES.RESPONSE_MODEL] = model;
        if (provider) {
          state.provider = provider;
          state.attributes[GEN_AI_ATTRIBUTES.SYSTEM] = provider;
        }
      },
      setAttribute(key: string, value: JsonValue) {
        state.attributes[key] = value;
      },
      setAttributes(attributes: JsonObject) {
        Object.assign(state.attributes, attributes);
      },
      setRetryCount(count: number) {
        state.retryCount = Math.max(0, Math.min(100, Math.trunc(count)));
      },
      setSideEffectHint(hint: SideEffectHint) {
        state.sideEffectHint = hint;
      },
      recordError(error: unknown, options?: { retryable?: boolean }) {
        state.error = normalizeEdgeError(error, captureMode, options);
      },
    };
  }

  private finalizeAndEnqueue(state: MutableSpanState): void {
    if (this.disabled) {
      return;
    }

    try {
      const endedAtMs = Math.max(state.startedAtMs, Date.now());
      const sanitizedInput = sanitizeEdgePayload(state.input, {
        captureMode: this.captureMode,
        maxPayloadBytes: this.maxPayloadBytes,
      });
      const sanitizedOutput = sanitizeEdgePayload(state.output, {
        captureMode: this.captureMode,
        maxPayloadBytes: this.maxPayloadBytes,
      });

      const span: IngestSpan = {
        externalTraceId: state.externalTraceId,
        externalSpanId: state.externalSpanId,
        parentSpanId: state.parentSpanId,
        ...(state.agentName ? { agentName: state.agentName } : {}),
        ...(state.agentVersion ? { agentVersion: state.agentVersion } : {}),
        name: state.name,
        kind: state.kind,
        status: state.error ? 'error' : 'ok',
        ...(state.provider ? { provider: state.provider } : {}),
        ...(state.model ? { model: state.model } : {}),
        startedAt: new Date(state.startedAtMs).toISOString(),
        endedAt: new Date(endedAtMs).toISOString(),
        durationMs: endedAtMs - state.startedAtMs,
        retryCount: state.retryCount,
        ...(state.usage ? { usage: state.usage } : {}),
        attributes: sanitizeEdgeObject(state.attributes, this.captureMode),
        ...(sanitizedInput !== undefined ? { input: sanitizedInput } : {}),
        ...(sanitizedOutput !== undefined ? { output: sanitizedOutput } : {}),
        ...(state.error ? { error: state.error } : {}),
        ...(state.sideEffectHint ? { sideEffectHint: state.sideEffectHint } : {}),
        ...(state.traceMetadata
          ? { traceMetadata: sanitizeEdgeObject(state.traceMetadata, this.captureMode) }
          : {}),
      };

      this.transport.enqueue(span);
    } catch (err) {
      this.reportError(err instanceof Error ? err : new Error(String(err)), {
        operation: 'serialize',
      });
    }
  }

  private reportError(error: Error, context: SdkErrorContext): void {
    if (!this.onError) {
      return;
    }
    try {
      this.onError(error, context);
    } catch {
      // Fail-open guarantee.
    }
  }
}

export function createEvalLoomClient(options: EvalLoomClientOptions): EvalLoomClient {
  return new EvalLoomClient(options);
}
