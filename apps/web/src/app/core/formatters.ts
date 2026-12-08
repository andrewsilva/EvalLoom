import type { SpanRecord, SpanTreeNode } from '@evalloom/contracts';

export interface WaterfallBounds {
  offsetPct: number;
  widthPct: number;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return '0ms';
  }
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatCostUsd(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) {
    return '$0.0000';
  }
  if (cost < 0.01) {
    return `$${cost.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')}`;
  }
  return `$${cost.toFixed(4)}`;
}

export function formatRate(rate: number): string {
  if (!Number.isFinite(rate)) {
    return '0.0%';
  }
  return `${(Math.max(0, Math.min(1, rate)) * 100).toFixed(1)}%`;
}

export function formatTokens(count: number): string {
  if (!Number.isFinite(count) || count <= 0) {
    return '0';
  }
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(2)}M`;
  }
  if (count >= 10_000) {
    return `${(count / 1_000).toFixed(1)}k`;
  }
  return count.toLocaleString('en-US');
}

export function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function computeWaterfallBounds(
  traceStartedAtIso: string,
  traceDurationMs: number,
  span: Pick<SpanRecord, 'startedAt' | 'durationMs'>
): WaterfallBounds {
  const safeTraceDuration = Math.max(1, traceDurationMs);
  const traceStartMs = new Date(traceStartedAtIso).getTime();
  const spanStartMs = new Date(span.startedAt).getTime();

  const rawOffset = ((spanStartMs - traceStartMs) / safeTraceDuration) * 100;
  const offsetPct = Math.max(0, Math.min(98, rawOffset));
  const rawWidth = (Math.max(1, span.durationMs) / safeTraceDuration) * 100;
  const widthPct = Math.max(2, Math.min(100 - offsetPct, rawWidth));

  return {
    offsetPct: Number(offsetPct.toFixed(2)),
    widthPct: Number(widthPct.toFixed(2)),
  };
}

export function slugifyProjectName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function findFirstSpan(tree: ReadonlyArray<SpanTreeNode>): SpanTreeNode | null {
  return tree[0] ?? null;
}

export function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
