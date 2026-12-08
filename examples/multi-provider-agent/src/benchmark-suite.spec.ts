import { describe, expect, it } from 'vitest';
import { buildActiveVariants, GOLDEN_INCIDENT_CASES } from './benchmark-suite.js';

describe('examples/multi-provider-agent — Benchmark Suite Config', () => {
  it('ships 8 well-formed golden incident cases across all 4 triage categories', () => {
    expect(GOLDEN_INCIDENT_CASES).toHaveLength(8);
    const categories = new Set(
      GOLDEN_INCIDENT_CASES.map((c) => (c.expectedOutput as Record<string, string>).category)
    );
    expect([...categories].sort()).toEqual(['billing', 'general', 'security', 'technical']);
  });

  it('builds active experiment variants strictly from configured providers and env overrides', () => {
    const variants = buildActiveVariants(new Set(['anthropic', 'deepseek', 'gemini']), {
      ANTHROPIC_MODEL: 'claude-sonnet-4-5',
      DEEPSEEK_MODEL: 'deepseek-chat',
      GEMINI_MODEL: 'gemini-2.5-flash',
    });

    expect(variants.map((v) => `${v.provider}/${v.model}`)).toEqual([
      'anthropic/claude-sonnet-4-5',
      'deepseek/deepseek-chat',
      'gemini/gemini-2.5-flash',
    ]);
  });
});
