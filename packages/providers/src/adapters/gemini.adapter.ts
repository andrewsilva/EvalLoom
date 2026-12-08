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

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{
        text?: string;
        functionCall?: { name?: string; args?: unknown };
      }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    cachedContentTokenCount?: number;
  };
}

export class GeminiAdapter implements LlmProviderAdapter {
  readonly kind = 'gemini' as const;
  readonly label = 'Google Gemini';
  readonly isLocal = false;
  readonly defaultBaseUrl: string;
  readonly suggestedModels = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'] as const;

  private readonly apiKey?: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(options: AdapterHttpOptions = {}) {
    this.defaultBaseUrl = (options.baseUrl ?? 'https://generativelanguage.googleapis.com').replace(
      /\/+$/,
      ''
    );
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
        'GEMINI_API_KEY is not configured for provider "gemini"'
      );
    }

    const baseUrl = (request.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '');
    const startedAt = Date.now();

    const systemText = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');

    const contents = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const payload: Record<string, unknown> = {
      contents,
      ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
      generationConfig: {
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.maxTokens !== undefined ? { maxOutputTokens: request.maxTokens } : {}),
        ...(request.jsonMode ? { responseMimeType: 'application/json' } : {}),
      },
    };

    const url = `${baseUrl}/v1beta/models/${encodeURIComponent(request.model)}:generateContent`;
    const send = () =>
      this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': this.apiKey!,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(request.timeoutMs ?? this.defaultTimeoutMs),
      });

    let response = await send();
    if (!response.ok && (response.status === 503 || response.status === 429)) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      response = await send();
    }

    if (!response.ok) {
      const errorBody = (await response.text().catch(() => '')).slice(0, 240);
      throw new ProviderExecutionError(
        this.kind,
        `Gemini API returned HTTP ${response.status}${errorBody ? `: ${errorBody}` : ''}`,
        response.status
      );
    }

    const data = (await response.json()) as GeminiGenerateContentResponse;
    const candidate = data.candidates?.[0];
    const textChunks: string[] = [];
    const toolCalls: LlmToolCallResult[] = [];

    for (const part of candidate?.content?.parts ?? []) {
      if (part.text) {
        textChunks.push(part.text);
      }
      if (part.functionCall?.name) {
        toolCalls.push({
          name: part.functionCall.name,
          argumentsJson: JSON.stringify(part.functionCall.args ?? {}),
        });
      }
    }

    return {
      provider: this.kind,
      model: request.model,
      content: textChunks.join('\n'),
      toolCalls,
      usage: {
        inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        cachedInputTokens: data.usageMetadata?.cachedContentTokenCount ?? 0,
      },
      latencyMs: Math.max(0, Date.now() - startedAt),
      finishReason: candidate?.finishReason ?? null,
    };
  }
}
