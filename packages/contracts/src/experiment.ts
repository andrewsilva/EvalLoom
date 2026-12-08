import { z } from 'zod';
import { IsoDateTimeSchema, JsonObjectSchema } from './common.js';
import { EvaluatorConfigSchema } from './evaluation.js';
import { TokenUsageSchema } from './telemetry.js';

export const ProviderKindSchema = z.enum([
  'openai',
  'anthropic',
  'gemini',
  'deepseek',
  'ollama',
  'openai_compatible',
]);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

export const LlmMessageRoleSchema = z.enum(['system', 'user', 'assistant', 'tool']);
export type LlmMessageRole = z.infer<typeof LlmMessageRoleSchema>;

export const LlmMessageSchema = z.object({
  role: LlmMessageRoleSchema,
  content: z.string(),
});
export type LlmMessage = z.infer<typeof LlmMessageSchema>;

export const LlmToolCallResultSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  argumentsJson: z.string().default('{}'),
});
export type LlmToolCallResult = z.infer<typeof LlmToolCallResultSchema>;

export const LlmCompletionRequestSchema = z.object({
  provider: ProviderKindSchema,
  model: z.string().trim().min(1).max(120),
  messages: z.array(LlmMessageSchema).min(1),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(32768).optional(),
  baseUrl: z.string().url().optional(),
  timeoutMs: z.number().int().min(500).max(120_000).optional(),
  jsonMode: z.boolean().optional(),
});
export type LlmCompletionRequest = z.infer<typeof LlmCompletionRequestSchema>;

export const LlmCompletionResponseSchema = z.object({
  provider: ProviderKindSchema,
  model: z.string(),
  content: z.string(),
  toolCalls: z.array(LlmToolCallResultSchema).default([]),
  usage: TokenUsageSchema,
  latencyMs: z.number().int().min(0),
  finishReason: z.string().nullable().default(null),
});
export type LlmCompletionResponse = z.infer<typeof LlmCompletionResponseSchema>;

export const ProviderCatalogEntrySchema = z.object({
  provider: ProviderKindSchema,
  label: z.string(),
  isLocal: z.boolean(),
  configured: z.boolean(),
  defaultBaseUrl: z.string(),
  suggestedModels: z.array(z.string()),
});
export type ProviderCatalogEntry = z.infer<typeof ProviderCatalogEntrySchema>;

export const ExperimentVariantConfigSchema = z.object({
  name: z.string().trim().min(1).max(120),
  provider: ProviderKindSchema,
  model: z.string().trim().min(1).max(120),
  systemPrompt: z
    .string()
    .max(8000)
    .default('You are a helpful AI agent. Respond concisely in JSON when requested.'),
  promptTemplate: z.string().max(8000).default('{{input}}'),
  temperature: z.number().min(0).max(2).default(0.1),
  maxTokens: z.number().int().min(1).max(8192).default(512),
  baseUrl: z.string().url().optional(),
});
export type ExperimentVariantConfig = z.infer<typeof ExperimentVariantConfigSchema>;

export const CreateExperimentInputSchema = z.object({
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(500).optional(),
  datasetId: z.string().uuid(),
  variants: z.array(ExperimentVariantConfigSchema).min(1).max(10),
  evaluators: z.array(EvaluatorConfigSchema).min(1).max(20),
  markFirstAsBaseline: z.boolean().default(true),
  metadata: JsonObjectSchema.default({}),
});
export type CreateExperimentInput = z.infer<typeof CreateExperimentInputSchema>;

export const ExperimentStatusSchema = z.enum(['completed', 'failed']);
export type ExperimentStatus = z.infer<typeof ExperimentStatusSchema>;

export const ExperimentVariantResultSchema = z.object({
  id: z.string().uuid(),
  experimentId: z.string().uuid(),
  variantName: z.string(),
  provider: ProviderKindSchema,
  model: z.string(),
  evaluationRunId: z.string().uuid().nullable(),
  passRate: z.number().min(0).max(1),
  avgScore: z.number().min(0).max(1),
  avgDurationMs: z.number().min(0),
  totalInputTokens: z.number().int().min(0),
  totalOutputTokens: z.number().int().min(0),
  totalEstimatedCostUsd: z.number().min(0),
  errorCount: z.number().int().min(0),
  config: ExperimentVariantConfigSchema,
});
export type ExperimentVariantResult = z.infer<typeof ExperimentVariantResultSchema>;

export const ExperimentHighlightsSchema = z.object({
  bestQualityVariant: z.string().nullable(),
  fastestVariant: z.string().nullable(),
  lowestCostVariant: z.string().nullable(),
});
export type ExperimentHighlights = z.infer<typeof ExperimentHighlightsSchema>;

export const ExperimentSummarySchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  datasetId: z.string().uuid(),
  datasetName: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: ExperimentStatusSchema,
  variantCount: z.number().int().min(0),
  highlights: ExperimentHighlightsSchema,
  metadata: JsonObjectSchema,
  createdAt: IsoDateTimeSchema,
});
export type ExperimentSummary = z.infer<typeof ExperimentSummarySchema>;

export const ExperimentDetailSchema = ExperimentSummarySchema.extend({
  variants: z.array(ExperimentVariantResultSchema),
});
export type ExperimentDetail = z.infer<typeof ExperimentDetailSchema>;
