import type {
  LlmCompletionRequest,
  LlmCompletionResponse,
  ProviderCatalogEntry,
  ProviderKind,
} from '@evalloom/contracts';
import { AnthropicAdapter } from './adapters/anthropic.adapter.js';
import { GeminiAdapter } from './adapters/gemini.adapter.js';
import { OllamaAdapter } from './adapters/ollama.adapter.js';
import { OpenAiCompatibleAdapter } from './adapters/openai-compatible.adapter.js';
import { ProviderExecutionError, type LlmProviderAdapter } from './types.js';

export class ProviderRegistry {
  private readonly adapters = new Map<ProviderKind, LlmProviderAdapter>();

  register(adapter: LlmProviderAdapter): void {
    this.adapters.set(adapter.kind, adapter);
  }

  getAdapter(kind: ProviderKind): LlmProviderAdapter {
    const adapter = this.adapters.get(kind);
    if (!adapter) {
      throw new ProviderExecutionError(kind, `No adapter registered for provider "${kind}"`);
    }
    return adapter;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const adapter = this.getAdapter(request.provider);
    return adapter.complete(request);
  }

  getCatalog(): ProviderCatalogEntry[] {
    return [...this.adapters.values()].map((adapter) => ({
      provider: adapter.kind,
      label: adapter.label,
      isLocal: adapter.isLocal,
      configured: adapter.isConfigured(),
      defaultBaseUrl: adapter.defaultBaseUrl,
      suggestedModels: [...adapter.suggestedModels],
    }));
  }
}

export function createDefaultProviderRegistry(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: typeof globalThis.fetch
): ProviderRegistry {
  const registry = new ProviderRegistry();

  registry.register(
    new OpenAiCompatibleAdapter({
      kind: 'openai',
      label: 'OpenAI',
      defaultBaseUrl: env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
      apiKey: env.OPENAI_API_KEY,
      suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
      fetchImpl,
    })
  );

  registry.register(
    new AnthropicAdapter({
      baseUrl: env.ANTHROPIC_BASE_URL,
      apiKey: env.ANTHROPIC_API_KEY,
      fetchImpl,
    })
  );

  registry.register(
    new GeminiAdapter({
      baseUrl: env.GEMINI_BASE_URL,
      apiKey: env.GEMINI_API_KEY,
      fetchImpl,
    })
  );

  registry.register(
    new OpenAiCompatibleAdapter({
      kind: 'deepseek',
      label: 'DeepSeek',
      defaultBaseUrl: env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com/v1',
      apiKey: env.DEEPSEEK_API_KEY,
      suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
      fetchImpl,
    })
  );

  registry.register(
    new OllamaAdapter({
      baseUrl: env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434',
      fetchImpl,
    })
  );

  registry.register(
    new OpenAiCompatibleAdapter({
      kind: 'openai_compatible',
      label: 'OpenAI-Compatible',
      defaultBaseUrl: env.OPENAI_COMPATIBLE_BASE_URL ?? 'http://127.0.0.1:8000/v1',
      apiKey: env.OPENAI_COMPATIBLE_API_KEY,
      isLocal: !env.OPENAI_COMPATIBLE_API_KEY,
      suggestedModels: ['custom-model'],
      fetchImpl,
    })
  );

  return registry;
}
