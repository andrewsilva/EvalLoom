import type {
  LlmCompletionRequest,
  LlmCompletionResponse,
  LlmToolCallResult,
} from '@evalloom/contracts';
import {
  ProviderExecutionError,
  type AdapterHttpOptions,
  type LlmProviderAdapter,
} from '../types.js';

interface OllamaChatResponse {
  model?: string;
  done_reason?: string;
  message?: {
    content?: string;
    tool_calls?: Array<{
      function?: { name?: string; arguments?: unknown };
    }>;
  };
  prompt_eval_count?: number;
  eval_count?: number;
}

interface OllamaTagsResponse {
  models?: Array<{ name?: string }>;
}

export class OllamaAdapter implements LlmProviderAdapter {
  readonly kind = 'ollama' as const;
  readonly label = 'Ollama (Local)';
  readonly isLocal = true;
  readonly defaultBaseUrl: string;
  readonly suggestedModels = ['llama3.2', 'qwen2.5:7b', 'mistral'] as const;

  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(options: AdapterHttpOptions = {}) {
    this.defaultBaseUrl = (options.baseUrl ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 60_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return true;
  }

  async listLocalModels(baseUrlOverride?: string): Promise<string[]> {
    const baseUrl = (baseUrlOverride ?? this.defaultBaseUrl).replace(/\/+$/, '');
    const response = await this.fetchImpl(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      return [];
    }
    const data = (await response.json()) as OllamaTagsResponse;
    return (data.models ?? [])
      .map((m) => m.name)
      .filter((name): name is string => typeof name === 'string' && name.length > 0);
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const baseUrl = (request.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '');
    const startedAt = Date.now();

    const payload: Record<string, unknown> = {
      model: request.model,
      stream: false,
      messages: request.messages,
      ...(request.jsonMode ? { format: 'json' } : {}),
      options: {
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.maxTokens !== undefined ? { num_predict: request.maxTokens } : {}),
      },
    };

    const response = await this.fetchImpl(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(request.timeoutMs ?? this.defaultTimeoutMs),
    });

    if (!response.ok) {
      throw new ProviderExecutionError(
        this.kind,
        `Ollama API returned HTTP ${response.status}`,
        response.status
      );
    }

    const data = (await response.json()) as OllamaChatResponse;
    const toolCalls: LlmToolCallResult[] = (data.message?.tool_calls ?? [])
      .filter((tc) => Boolean(tc.function?.name))
      .map((tc) => ({
        name: tc.function!.name!,
        argumentsJson: JSON.stringify(tc.function?.arguments ?? {}),
      }));

    return {
      provider: this.kind,
      model: data.model ?? request.model,
      content: data.message?.content ?? '',
      toolCalls,
      usage: {
        inputTokens: data.prompt_eval_count ?? 0,
        outputTokens: data.eval_count ?? 0,
        cachedInputTokens: 0,
      },
      latencyMs: Math.max(0, Date.now() - startedAt),
      finishReason: data.done_reason ?? 'stop',
    };
  }
}
