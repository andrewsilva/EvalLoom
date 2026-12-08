import { z } from 'zod';
import { IsoDateTimeSchema } from './common.js';

export const MetricsOverviewQuerySchema = z.object({
  agentId: z.string().uuid().optional(),
  from: IsoDateTimeSchema.optional(),
  to: IsoDateTimeSchema.optional(),
});
export type MetricsOverviewQuery = z.infer<typeof MetricsOverviewQuerySchema>;

export const ModelMetricsSchema = z.object({
  provider: z.string(),
  model: z.string(),
  spanCount: z.number().int().min(0),
  errorCount: z.number().int().min(0),
  avgDurationMs: z.number().min(0),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
});
export type ModelMetrics = z.infer<typeof ModelMetricsSchema>;

export const AgentMetricsSchema = z.object({
  agentId: z.string().uuid().nullable(),
  agentName: z.string(),
  traceCount: z.number().int().min(0),
  errorCount: z.number().int().min(0),
  successRate: z.number().min(0).max(1),
  avgDurationMs: z.number().min(0),
  estimatedCostUsd: z.number().min(0),
});
export type AgentMetrics = z.infer<typeof AgentMetricsSchema>;

export const MetricsOverviewSchema = z.object({
  totalTraces: z.number().int().min(0),
  okTraces: z.number().int().min(0),
  errorTraces: z.number().int().min(0),
  runningTraces: z.number().int().min(0),
  successRate: z.number().min(0).max(1),
  errorRate: z.number().min(0).max(1),
  avgDurationMs: z.number().min(0),
  p50DurationMs: z.number().min(0),
  p95DurationMs: z.number().min(0),
  p99DurationMs: z.number().min(0),
  totalInputTokens: z.number().int().min(0),
  totalOutputTokens: z.number().int().min(0),
  totalCachedInputTokens: z.number().int().min(0),
  totalEstimatedCostUsd: z.number().min(0),
  toolSpanCount: z.number().int().min(0),
  toolSuccessRate: z.number().min(0).max(1),
  byModel: z.array(ModelMetricsSchema),
  byAgent: z.array(AgentMetricsSchema),
});
export type MetricsOverview = z.infer<typeof MetricsOverviewSchema>;
