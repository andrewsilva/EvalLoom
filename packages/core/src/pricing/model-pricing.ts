export const PRICING_CATALOG_VERSION = '2026-12-v1';

export interface ModelPricingEntry {
  provider: string;
  modelPrefix: string;
  inputPer1MTokensUsd: number;
  outputPer1MTokensUsd: number;
  cachedInputPer1MTokensUsd?: number;
}

export interface CostEstimateInput {
  provider?: string | null;
  model?: string | null;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
}

export interface CostEstimateResult {
  estimatedCostUsd: number;
  pricingVersion: string | null;
}

const LOCAL_PROVIDERS = new Set(['ollama', 'local', 'vllm', 'lmstudio', 'llama.cpp']);

const PROVIDER_ALIASES: Record<string, string> = {
  gemini: 'google',
  'google-genai': 'google',
};

const DEFAULT_PRICING_CATALOG: ReadonlyArray<ModelPricingEntry> = [
  // OpenAI
  {
    provider: 'openai',
    modelPrefix: 'gpt-4o-mini',
    inputPer1MTokensUsd: 0.15,
    outputPer1MTokensUsd: 0.6,
    cachedInputPer1MTokensUsd: 0.075,
  },
  {
    provider: 'openai',
    modelPrefix: 'gpt-4o',
    inputPer1MTokensUsd: 2.5,
    outputPer1MTokensUsd: 10.0,
    cachedInputPer1MTokensUsd: 1.25,
  },
  {
    provider: 'openai',
    modelPrefix: 'gpt-4.1-mini',
    inputPer1MTokensUsd: 0.4,
    outputPer1MTokensUsd: 1.6,
    cachedInputPer1MTokensUsd: 0.1,
  },
  {
    provider: 'openai',
    modelPrefix: 'gpt-4.1',
    inputPer1MTokensUsd: 2.0,
    outputPer1MTokensUsd: 8.0,
    cachedInputPer1MTokensUsd: 0.5,
  },
  // Anthropic
  {
    provider: 'anthropic',
    modelPrefix: 'claude-haiku-5-5',
    inputPer1MTokensUsd: 0.1,
    outputPer1MTokensUsd: 0.5,
    cachedInputPer1MTokensUsd: 0.01,
  },
  {
    provider: 'anthropic',
    modelPrefix: 'claude-sonnet-5-5',
    inputPer1MTokensUsd: 2.0,
    outputPer1MTokensUsd: 10.0,
    cachedInputPer1MTokensUsd: 0.2,
  },
  {
    provider: 'anthropic',
    modelPrefix: 'claude-opus-5-5',
    inputPer1MTokensUsd: 4.0,
    outputPer1MTokensUsd: 20.0,
    cachedInputPer1MTokensUsd: 0.4,
  },
  {
    provider: 'anthropic',
    modelPrefix: 'claude-3-5-haiku',
    inputPer1MTokensUsd: 0.8,
    outputPer1MTokensUsd: 4.0,
    cachedInputPer1MTokensUsd: 0.08,
  },
  {
    provider: 'anthropic',
    modelPrefix: 'claude-haiku-4',
    inputPer1MTokensUsd: 0.8,
    outputPer1MTokensUsd: 4.0,
    cachedInputPer1MTokensUsd: 0.08,
  },
  {
    provider: 'anthropic',
    modelPrefix: 'claude-3-7-sonnet',
    inputPer1MTokensUsd: 3.0,
    outputPer1MTokensUsd: 15.0,
    cachedInputPer1MTokensUsd: 0.3,
  },
  {
    provider: 'anthropic',
    modelPrefix: 'claude-sonnet-4',
    inputPer1MTokensUsd: 3.0,
    outputPer1MTokensUsd: 15.0,
    cachedInputPer1MTokensUsd: 0.3,
  },
  // Google Gemini
  {
    provider: 'google',
    modelPrefix: 'gemini-3.8-flash',
    inputPer1MTokensUsd: 0.2,
    outputPer1MTokensUsd: 0.8,
    cachedInputPer1MTokensUsd: 0.05,
  },
  {
    provider: 'google',
    modelPrefix: 'gemini-3.5-flash-lite',
    inputPer1MTokensUsd: 0.075,
    outputPer1MTokensUsd: 0.3,
    cachedInputPer1MTokensUsd: 0.02,
  },
  {
    provider: 'google',
    modelPrefix: 'gemini-2.5-flash',
    inputPer1MTokensUsd: 0.15,
    outputPer1MTokensUsd: 0.6,
    cachedInputPer1MTokensUsd: 0.0375,
  },
  {
    provider: 'google',
    modelPrefix: 'gemini-2.0-flash',
    inputPer1MTokensUsd: 0.1,
    outputPer1MTokensUsd: 0.4,
    cachedInputPer1MTokensUsd: 0.025,
  },
  {
    provider: 'google',
    modelPrefix: 'gemini-2.5-pro',
    inputPer1MTokensUsd: 1.25,
    outputPer1MTokensUsd: 10.0,
    cachedInputPer1MTokensUsd: 0.3125,
  },
  // DeepSeek
  {
    provider: 'deepseek',
    modelPrefix: 'deepseek-chat',
    inputPer1MTokensUsd: 0.27,
    outputPer1MTokensUsd: 1.1,
    cachedInputPer1MTokensUsd: 0.07,
  },
  {
    provider: 'deepseek',
    modelPrefix: 'deepseek-reasoner',
    inputPer1MTokensUsd: 0.55,
    outputPer1MTokensUsd: 2.19,
    cachedInputPer1MTokensUsd: 0.14,
  },
];

function roundUsd(amount: number): number {
  return Math.round(amount * 1_000_000) / 1_000_000;
}

export function estimateSpanCost(
  input: CostEstimateInput,
  catalog: ReadonlyArray<ModelPricingEntry> = DEFAULT_PRICING_CATALOG
): CostEstimateResult {
  const rawProvider = input.provider?.trim().toLowerCase() ?? '';
  const provider = PROVIDER_ALIASES[rawProvider] ?? rawProvider;
  const model = input.model?.trim().toLowerCase() ?? '';

  if (!provider && !model) {
    return { estimatedCostUsd: 0, pricingVersion: null };
  }

  if (LOCAL_PROVIDERS.has(provider)) {
    return { estimatedCostUsd: 0, pricingVersion: PRICING_CATALOG_VERSION };
  }

  const matched = catalog.find((entry) => {
    const providerMatches = !provider || entry.provider === provider;
    return providerMatches && model.startsWith(entry.modelPrefix);
  });

  if (!matched) {
    return { estimatedCostUsd: 0, pricingVersion: null };
  }

  const cachedTokens = Math.min(input.cachedInputTokens ?? 0, input.inputTokens);
  const uncachedInputTokens = Math.max(0, input.inputTokens - cachedTokens);
  const cachedRate = matched.cachedInputPer1MTokensUsd ?? matched.inputPer1MTokensUsd;

  const inputCost = (uncachedInputTokens / 1_000_000) * matched.inputPer1MTokensUsd;
  const cachedCost = (cachedTokens / 1_000_000) * cachedRate;
  const outputCost = (input.outputTokens / 1_000_000) * matched.outputPer1MTokensUsd;

  return {
    estimatedCostUsd: roundUsd(inputCost + cachedCost + outputCost),
    pricingVersion: PRICING_CATALOG_VERSION,
  };
}
