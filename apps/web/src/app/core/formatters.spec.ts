import { describe, expect, it } from 'vitest';
import {
  computeWaterfallBounds,
  formatCostUsd,
  formatDurationMs,
  formatRate,
  formatTokens,
  slugifyProjectName,
} from './formatters.js';

describe('Dashboard formatters & waterfall calculations', () => {
  it('formats durations, USD costs, rates, and token counts cleanly', () => {
    expect(formatDurationMs(0)).toBe('0ms');
    expect(formatDurationMs(245)).toBe('245ms');
    expect(formatDurationMs(1240)).toBe('1.24s');

    expect(formatCostUsd(0)).toBe('$0.0000');
    expect(formatCostUsd(0.00025)).toBe('$0.00025');
    expect(formatCostUsd(0.123456)).toBe('$0.1235');

    expect(formatRate(0.5)).toBe('50.0%');
    expect(formatRate(1)).toBe('100.0%');

    expect(formatTokens(420)).toBe('420');
    expect(formatTokens(15_400)).toBe('15.4k');
    expect(formatTokens(1_250_000)).toBe('1.25M');
  });

  it('computes bounded waterfall percentages for child spans', () => {
    const traceStart = '2026-12-08T10:00:00.000Z';

    const child = computeWaterfallBounds(traceStart, 1000, {
      startedAt: '2026-12-08T10:00:00.250Z',
      durationMs: 500,
    });
    expect(child).toEqual({ offsetPct: 25, widthPct: 50 });

    // Zero-duration span still gets a minimum visible width bar
    const instant = computeWaterfallBounds(traceStart, 1000, {
      startedAt: '2026-12-08T10:00:00.990Z',
      durationMs: 0,
    });
    expect(instant.offsetPct).toBeLessThanOrEqual(98);
    expect(instant.widthPct).toBeGreaterThanOrEqual(2);
  });

  it('slugifies arbitrary project names into valid URL slugs', () => {
    expect(slugifyProjectName('Support Triage Prod!')).toBe('support-triage-prod');
    expect(slugifyProjectName('  AI_Agent  v2  ')).toBe('ai-agent-v2');
  });
});
