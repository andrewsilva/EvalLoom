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

interface AnthropicMessageResponse {
  model?: string;
  stop_reason?: string | null;
  content?: Array<
    | { type: 'text'; text?: string }
    | { type: 'tool_use'; id?: string; name?: string; input?: unknown }
  >;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

export class AnthropicAdapter implements LlmProviderAdapter {
  readonly kind = 'anthropic' as const;
  readonly label = 'Anthropic';
  readonly isLocal = false;
  readonly defaultBaseUrl: string;
  readonly suggestedModels = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'] as const;

  private readonly apiKey?: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(options: AdapterHttpOptions = {}) {
    this.defaultBaseUrl = (options.baseUrl ?? 'https://api.anthropic.com').replace(/\/+$/, '');
    this.apiKey = options.apiKey?.trim() || undefined;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    if (!this.apiKey) {
      throw new ProviderExecutionError(
        this.kind,
        'ANTHROPIC_API_KEY is not configured for provider "anthropic"'
      );
    }

    const baseUrl = (request.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '');
    const startedAt = Date.now();

    const systemParts = request.messages.filter((m) => m.role === 'system').map((m) => m.content);
    const messages = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      }));

    const isClaude5Series = /^claude-[a-z-]+-5\b/i.test(request.model);

    const buildPayload = (includeTemperature: boolean): Record<string, unknown> => ({
      model: request.model,
      max_tokens: request.maxTokens ?? 512,
      messages,
      ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
      ...(includeTemperature && request.temperature !== undefined
        ? { temperature: request.temperature }
        : {}),
    });

    const headers = {
      'content-type': 'application/json',
      'x-api-key': this.apiKey,
      'anthropic-version': '2023-06-01',
    };

    const send = (includeTemperature: boolean) =>
      this.fetchImpl(`${baseUrl}/v1/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildPayload(includeTemperature)),
        signal: AbortSignal.timeout(request.timeoutMs ?? this.defaultTimeoutMs),
      });

    let response = await send(!isClaude5Series);

    if (!response.ok && !isClaude5Series && response.status === 400) {
      const errorBody = await response.text().catch(() => '');
      if (errorBody.toLowerCase().includes('temperature')) {
        response = await send(false);
      } else {
        throw new ProviderExecutionError(
          this.kind,
          `Anthropic API returned HTTP ${response.status}${errorBody ? `: ${errorBody.slice(0, 240)}` : ''}`,
          response.status
        );
      }
    }

    if (!response.ok) {
      const errorBody = (await response.text().catch(() => '')).slice(0, 240);
      throw new ProviderExecutionError(
        this.kind,
        `Anthropic API returned HTTP ${response.status}${errorBody ? `: ${errorBody}` : ''}`,
        response.status
      );
    }

    const data = (await response.json()) as AnthropicMessageResponse;
    const textChunks: string[] = [];
    const toolCalls: LlmToolCallResult[] = [];

    for (const block of data.content ?? []) {
      if (block.type === 'text' && block.text) {
        textChunks.push(block.text);
      } else if (block.type === 'tool_use' && block.name) {
        toolCalls.push({
          ...(block.id ? { id: block.id } : {}),
          name: block.name,
          argumentsJson: JSON.stringify(block.input ?? {}),
        });
      }
    }

    return {
      provider: this.kind,
      model: data.model ?? request.model,
      content: textChunks.join('\n'),
      toolCalls,
      usage: {
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
        cachedInputTokens: data.usage?.cache_read_input_tokens ?? 0,
      },
      latencyMs: Math.max(0, Date.now() - startedAt),
      finishReason: data.stop_reason ?? null,
    };
  }
}
