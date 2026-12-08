import { z } from 'zod';
import {
  IsoDateTimeSchema,
  JsonValueSchema,
  ProviderKindSchema,
  SideEffectHintSchema,
  SpanStatusSchema,
} from './common.js';
import { TokenUsageSchema } from './telemetry.js';

export const ReplayModeSchema = z.enum(['simulated_tools']);
export type ReplayMode = z.infer<typeof ReplayModeSchema>;

export const ReplayTraceInputSchema = z.object({
  provider: ProviderKindSchema,
  model: z.string().trim().min(1).max(120),
  systemPromptOverride: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).default(0.1),
  maxTokens: z.number().int().min(1).max(8192).default(512),
  mode: ReplayModeSchema.default('simulated_tools'),
  baseUrl: z.string().url().optional(),
});
export type ReplayTraceInput = z.infer<typeof ReplayTraceInputSchema>;

export const SimulatedToolFixtureSchema = z.object({
  externalSpanId: z.string(),
  toolName: z.string(),
  sideEffectHint: SideEffectHintSchema.nullable(),
  originalStatus: SpanStatusSchema,
  stubbedReason: z.string(),
  recordedInput: JsonValueSchema.nullable(),
  recordedOutput: JsonValueSchema.nullable(),
});
export type SimulatedToolFixture = z.infer<typeof SimulatedToolFixtureSchema>;

export const ReplayStepDiffSchema = z.object({
  originalSpanId: z.string(),
  spanName: z.string(),
  originalProvider: z.string().nullable(),
  originalModel: z.string().nullable(),
  replayProvider: ProviderKindSchema,
  replayModel: z.string(),
  originalOutput: JsonValueSchema.nullable(),
  replayOutput: JsonValueSchema.nullable(),
  originalDurationMs: z.number().int().min(0),
  replayDurationMs: z.number().int().min(0),
  originalCostUsd: z.number().min(0),
  replayCostUsd: z.number().min(0),
  replayUsage: TokenUsageSchema,
  outputChanged: z.boolean(),
});
export type ReplayStepDiff = z.infer<typeof ReplayStepDiffSchema>;

export const TraceReplayResultSchema = z.object({
  originalTraceId: z.string().uuid(),
  originalTraceName: z.string(),
  mode: ReplayModeSchema,
  sideEffectsBlocked: z.number().int().min(0),
  replayedAt: IsoDateTimeSchema,
  originalDurationMs: z.number().int().min(0),
  replayDurationMs: z.number().int().min(0),
  latencyDeltaMs: z.number().int(),
  originalCostUsd: z.number().min(0),
  replayCostUsd: z.number().min(0),
  costDeltaUsd: z.number(),
  simulatedTools: z.array(SimulatedToolFixtureSchema),
  llmSteps: z.array(ReplayStepDiffSchema),
  summary: z.string(),
});
export type TraceReplayResult = z.infer<typeof TraceReplayResultSchema>;
