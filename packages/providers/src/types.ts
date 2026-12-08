import type {
  LlmCompletionRequest,
  LlmCompletionResponse,
  ProviderKind,
} from '@evalloom/contracts';

export interface LlmProviderAdapter {
  readonly kind: ProviderKind;
  readonly label: string;
  readonly isLocal: boolean;
  readonly defaultBaseUrl: string;
  readonly suggestedModels: ReadonlyArray<string>;
  isConfigured(): boolean;
  complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse>;
}

export class ProviderExecutionError extends Error {
  readonly provider: ProviderKind;
  readonly statusCode?: number;

  constructor(provider: ProviderKind, message: string, statusCode?: number) {
    super(message);
    this.name = 'ProviderExecutionError';
    this.provider = provider;
    this.statusCode = statusCode;
  }
}

export interface AdapterHttpOptions {
  apiKey?: string;
  baseUrl?: string;
  defaultTimeoutMs?: number;
  fetchImpl?: typeof globalThis.fetch;
}
