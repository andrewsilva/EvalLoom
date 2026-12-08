import { describe, expect, it } from 'vitest';
import { estimateSpanCost, PRICING_CATALOG_VERSION } from './model-pricing.js';

describe('Model pricing calculator', () => {
  it('computes USD cost with cached input token discount', () => {
    const result = estimateSpanCost({
      provider: 'openai',
      model: 'gpt-4o-mini-2026-01-01',
      inputTokens: 1_000_000,
      cachedInputTokens: 500_000,
      outputTokens: 500_000,
    });

    // 500k uncached * $0.15/1M ($0.075) + 500k cached * $0.075/1M ($0.0375) + 500k out * $0.60/1M ($0.30)
    expect(result.estimatedCostUsd).toBeCloseTo(0.4125, 6);
    expect(result.pricingVersion).toBe(PRICING_CATALOG_VERSION);
  });

  it('returns zero cost for local Ollama models', () => {
    const result = estimateSpanCost({
      provider: 'ollama',
      model: 'llama3.3:70b',
      inputTokens: 50_000,
      outputTokens: 10_000,
    });

    expect(result.estimatedCostUsd).toBe(0);
    expect(result.pricingVersion).toBe(PRICING_CATALOG_VERSION);
  });

  it('returns null pricingVersion for unknown cloud models', () => {
    const result = estimateSpanCost({
      provider: 'custom-cloud',
      model: 'unknown-v1',
      inputTokens: 1000,
      outputTokens: 500,
    });

    expect(result.estimatedCostUsd).toBe(0);
    expect(result.pricingVersion).toBeNull();
  });
});
