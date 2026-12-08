import type {
  LlmCompletionRequest,
  LlmCompletionResponse,
  LlmToolCallResult,
  ProviderKind,
} from '@evalloom/contracts';
import {
  ProviderExecutionError,
  type AdapterHttpOptions,
  type LlmProviderAdapter,
} from '../types.js';

interface OpenAiChatResponse {
  model?: string;
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
}

export interface OpenAiCompatibleConfig extends AdapterHttpOptions {
  kind: Extract<ProviderKind, 'openai' | 'deepseek' | 'openai_compatible'>;
  label: string;
  defaultBaseUrl: string;
  suggestedModels: ReadonlyArray<string>;
  isLocal?: boolean;
}

export class OpenAiCompatibleAdapter implements LlmProviderAdapter {
  readonly kind: Extract<ProviderKind, 'openai' | 'deepseek' | 'openai_compatible'>;
  readonly label: string;
  readonly isLocal: boolean;
  readonly defaultBaseUrl: string;
  readonly suggestedModels: ReadonlyArray<string>;

  private readonly apiKey?: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(config: OpenAiCompatibleConfig) {
    this.kind = config.kind;
    this.label = config.label;
    this.isLocal = config.isLocal ?? false;
    this.defaultBaseUrl = (config.baseUrl ?? config.defaultBaseUrl).replace(/\/+$/, '');
    this.suggestedModels = config.suggestedModels;
    this.apiKey = config.apiKey?.trim() || undefined;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 30_000;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return this.isLocal || Boolean(this.apiKey);
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    if (!this.isLocal && !this.apiKey) {
      throw new ProviderExecutionError(
        this.kind,
        `API key is not configured for provider "${this.kind}"`
      );
    }

    const baseUrl = (request.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '');
    const startedAt = Date.now();

    const headers: Record<string, string> = {
      'content-type': 'application/json',
    };
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }

    const payload: Record<string, unknown> = {
      model: request.model,
      messages: request.messages,
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
      ...(request.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    };

    const response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(request.timeoutMs ?? this.defaultTimeoutMs),
    });

    if (!response.ok) {
      const errorBody = (await response.text().catch(() => '')).slice(0, 240);
      throw new ProviderExecutionError(
        this.kind,
        `Provider "${this.kind}" returned HTTP ${response.status}${errorBody ? `: ${errorBody}` : ''}`,
        response.status
      );
    }

    const data = (await response.json()) as OpenAiChatResponse;
    const choice = data.choices?.[0];
    const toolCalls: LlmToolCallResult[] = (choice?.message?.tool_calls ?? [])
      .filter((tc) => Boolean(tc.function?.name))
      .map((tc) => ({
        ...(tc.id ? { id: tc.id } : {}),
        name: tc.function!.name!,
        argumentsJson: tc.function?.arguments ?? '{}',
      }));

    return {
      provider: this.kind,
      model: data.model ?? request.model,
      content: choice?.message?.content ?? '',
      toolCalls,
      usage: {
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
        cachedInputTokens: data.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      },
      latencyMs: Math.max(0, Date.now() - startedAt),
      finishReason: choice?.finish_reason ?? null,
    };
  }
}
