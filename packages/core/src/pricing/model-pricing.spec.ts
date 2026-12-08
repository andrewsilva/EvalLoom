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

  it('resolves pricing for gemini alias, anthropic claude-haiku-4, and deepseek-chat', () => {
    const gemini = estimateSpanCost({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      inputTokens: 100_000,
      outputTokens: 50_000,
    });
    expect(gemini.estimatedCostUsd).toBeGreaterThan(0);
    expect(gemini.pricingVersion).toBe(PRICING_CATALOG_VERSION);

    const claude = estimateSpanCost({
      provider: 'anthropic',
      model: 'claude-haiku-4-5',
      inputTokens: 100_000,
      outputTokens: 50_000,
    });
    expect(claude.estimatedCostUsd).toBeGreaterThan(0);

    const deepseek = estimateSpanCost({
      provider: 'deepseek',
      model: 'deepseek-chat',
      inputTokens: 100_000,
      outputTokens: 50_000,
    });
    expect(deepseek.estimatedCostUsd).toBeGreaterThan(0);
  });
});
