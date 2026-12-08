import { z } from 'zod';
import {
  IsoDateTimeSchema,
  JsonObjectSchema,
  JsonValueSchema,
  ProviderKindSchema,
  SpanStatusSchema,
} from './common.js';

export const CreateDatasetInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  version: z.string().trim().min(1).max(64).default('1.0.0'),
  tags: z.array(z.string().trim().min(1).max(48)).max(25).default([]),
  metadata: JsonObjectSchema.default({}),
});
export type CreateDatasetInput = z.infer<typeof CreateDatasetInputSchema>;

export const DatasetSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  version: z.string(),
  tags: z.array(z.string()),
  metadata: JsonObjectSchema,
  itemCount: z.number().int().min(0),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Dataset = z.infer<typeof DatasetSchema>;

export const DatasetItemInputSchema = z.object({
  input: JsonValueSchema,
  expectedOutput: JsonValueSchema.optional(),
  expectedToolCalls: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  context: JsonValueSchema.optional(),
  scenario: z.string().trim().min(1).max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(25).default([]),
  metadata: JsonObjectSchema.default({}),
  sourceTraceId: z.string().uuid().optional(),
});
export type DatasetItemInput = z.infer<typeof DatasetItemInputSchema>;

export const DatasetItemSchema = z.object({
  id: z.string().uuid(),
  datasetId: z.string().uuid(),
  projectId: z.string().uuid(),
  input: JsonValueSchema,
  expectedOutput: JsonValueSchema.nullable(),
  expectedToolCalls: z.array(z.string()),
  context: JsonValueSchema.nullable(),
  scenario: z.string().nullable(),
  tags: z.array(z.string()),
  metadata: JsonObjectSchema,
  sourceTraceId: z.string().uuid().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type DatasetItem = z.infer<typeof DatasetItemSchema>;

export const ImportDatasetItemsInputSchema = z
  .object({
    items: z.array(DatasetItemInputSchema).min(1).max(500).optional(),
    jsonl: z.string().min(1).max(2_000_000).optional(),
  })
  .refine((data) => data.items !== undefined || data.jsonl !== undefined, {
    message: 'Either items array or jsonl string must be provided',
  });
export type ImportDatasetItemsInput = z.infer<typeof ImportDatasetItemsInputSchema>;

export const PromoteTracesToDatasetInputSchema = z.object({
  traceIds: z.array(z.string().uuid()).min(1).max(200),
  scenario: z.string().trim().min(1).max(120).optional(),
});
export type PromoteTracesToDatasetInput = z.infer<typeof PromoteTracesToDatasetInputSchema>;

export const StructuredFieldTypeSchema = z.enum(['string', 'number', 'boolean', 'object', 'array']);
export type StructuredFieldType = z.infer<typeof StructuredFieldTypeSchema>;

export const ExactMatchEvaluatorSchema = z.object({
  type: z.literal('exact_match'),
  name: z.string().trim().min(1).max(120).optional(),
  caseSensitive: z.boolean().default(false),
  trim: z.boolean().default(true),
  fieldPath: z.string().trim().min(1).max(120).optional(),
});

export const ContainsEvaluatorSchema = z.object({
  type: z.literal('contains'),
  name: z.string().trim().min(1).max(120).optional(),
  substrings: z.array(z.string().min(1).max(200)).min(1).max(20),
  matchAll: z.boolean().default(true),
  caseSensitive: z.boolean().default(false),
});

export const RegexEvaluatorSchema = z.object({
  type: z.literal('regex'),
  name: z.string().trim().min(1).max(120).optional(),
  pattern: z.string().min(1).max(500),
  flags: z.string().max(8).default('i'),
});

export const JsonSchemaEvaluatorSchema = z.object({
  type: z.literal('json_schema'),
  name: z.string().trim().min(1).max(120).optional(),
  requiredFields: z.array(z.string().min(1).max(120)).default([]),
  fieldTypes: z.record(z.string().min(1).max(120), StructuredFieldTypeSchema).default({}),
});

export const ToolCallAccuracyEvaluatorSchema = z.object({
  type: z.literal('tool_call_accuracy'),
  name: z.string().trim().min(1).max(120).optional(),
  ordered: z.boolean().default(false),
  requireZeroToolErrors: z.boolean().default(true),
});

export const LatencyThresholdEvaluatorSchema = z.object({
  type: z.literal('latency_threshold'),
  name: z.string().trim().min(1).max(120).optional(),
  maxDurationMs: z.number().int().min(1),
});

export const CostThresholdEvaluatorSchema = z.object({
  type: z.literal('cost_threshold'),
  name: z.string().trim().min(1).max(120).optional(),
  maxCostUsd: z.number().min(0),
});

export const LlmJudgeEvaluatorSchema = z.object({
  type: z.literal('llm_judge'),
  name: z.string().trim().min(1).max(120).optional(),
  provider: ProviderKindSchema,
  model: z.string().trim().min(1).max(120),
  rubric: z.string().trim().min(5).max(4000),
  passThreshold: z.number().min(0).max(1).default(0.7),
});

export const EvaluatorConfigSchema = z.discriminatedUnion('type', [
  ExactMatchEvaluatorSchema,
  ContainsEvaluatorSchema,
  RegexEvaluatorSchema,
  JsonSchemaEvaluatorSchema,
  ToolCallAccuracyEvaluatorSchema,
  LatencyThresholdEvaluatorSchema,
  CostThresholdEvaluatorSchema,
  LlmJudgeEvaluatorSchema,
]);
export type EvaluatorConfig = z.infer<typeof EvaluatorConfigSchema>;

export const ObservedToolCallSchema = z.object({
  name: z.string().trim().min(1).max(120),
  status: SpanStatusSchema.default('ok'),
});
export type ObservedToolCall = z.infer<typeof ObservedToolCallSchema>;

export const EvaluationObservationSchema = z.object({
  datasetItemId: z.string().uuid(),
  actualOutput: JsonValueSchema.optional(),
  toolCalls: z.array(ObservedToolCallSchema).default([]),
  durationMs: z.number().int().min(0).default(0),
  estimatedCostUsd: z.number().min(0).default(0),
  traceId: z.string().uuid().optional(),
});
export type EvaluationObservation = z.infer<typeof EvaluationObservationSchema>;

export const CreateEvaluationRunInputSchema = z.object({
  datasetId: z.string().uuid(),
  name: z.string().trim().min(2).max(140),
  agentName: z.string().trim().min(1).max(120).optional(),
  agentVersion: z.string().trim().min(1).max(64).optional(),
  provider: z.string().trim().min(1).max(80).optional(),
  model: z.string().trim().min(1).max(120).optional(),
  promptVersion: z.string().trim().min(1).max(64).optional(),
  evaluators: z.array(EvaluatorConfigSchema).min(1).max(20),
  observations: z.array(EvaluationObservationSchema).min(1).max(500),
  markAsBaseline: z.boolean().default(false),
  metadata: JsonObjectSchema.default({}),
});
export type CreateEvaluationRunInput = z.infer<typeof CreateEvaluationRunInputSchema>;

export const EvaluationRunStatusSchema = z.enum(['completed', 'failed']);
export type EvaluationRunStatus = z.infer<typeof EvaluationRunStatusSchema>;

export const EvaluationResultSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
  datasetItemId: z.string().uuid(),
  traceId: z.string().uuid().nullable(),
  evaluatorName: z.string(),
  evaluatorType: z.string(),
  evaluatorVersion: z.string(),
  passed: z.boolean(),
  score: z.number().min(0).max(1),
  reason: z.string(),
  durationMs: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  details: JsonObjectSchema,
  createdAt: IsoDateTimeSchema,
});
export type EvaluationResult = z.infer<typeof EvaluationResultSchema>;

export const EvaluationRunSummarySchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  datasetId: z.string().uuid(),
  datasetName: z.string(),
  name: z.string(),
  status: EvaluationRunStatusSchema,
  agentName: z.string().nullable(),
  agentVersion: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  promptVersion: z.string().nullable(),
  isBaseline: z.boolean(),
  totalItems: z.number().int().min(0),
  totalEvaluations: z.number().int().min(0),
  passedEvaluations: z.number().int().min(0),
  passRate: z.number().min(0).max(1),
  avgScore: z.number().min(0).max(1),
  avgDurationMs: z.number().min(0),
  totalEstimatedCostUsd: z.number().min(0),
  evaluators: z.array(EvaluatorConfigSchema),
  metadata: JsonObjectSchema,
  createdAt: IsoDateTimeSchema,
});
export type EvaluationRunSummary = z.infer<typeof EvaluationRunSummarySchema>;

export const EvaluationRunDetailSchema = EvaluationRunSummarySchema.extend({
  results: z.array(EvaluationResultSchema),
});
export type EvaluationRunDetail = z.infer<typeof EvaluationRunDetailSchema>;

export const CompareRunsQuerySchema = z.object({
  baselineRunId: z.string().uuid(),
  candidateRunId: z.string().uuid(),
  maxPassRateDrop: z.coerce.number().min(0).max(1).default(0.02),
  maxLatencyIncreasePct: z.coerce.number().min(0).max(10).default(0.25),
  maxCostIncreasePct: z.coerce.number().min(0).max(10).default(0.25),
});
export type CompareRunsQuery = z.infer<typeof CompareRunsQuerySchema>;

export const RegressionCheckSchema = z.object({
  metric: z.enum(['pass_rate', 'avg_score', 'latency', 'cost']),
  baselineValue: z.number(),
  candidateValue: z.number(),
  delta: z.number(),
  passed: z.boolean(),
  thresholdDescription: z.string(),
});
export type RegressionCheck = z.infer<typeof RegressionCheckSchema>;

export const EvaluatorDiffSchema = z.object({
  evaluatorName: z.string(),
  evaluatorType: z.string(),
  baselinePassRate: z.number().min(0).max(1),
  candidatePassRate: z.number().min(0).max(1),
  delta: z.number(),
});
export type EvaluatorDiff = z.infer<typeof EvaluatorDiffSchema>;

export const RegressionComparisonSchema = z.object({
  baselineRunId: z.string().uuid(),
  candidateRunId: z.string().uuid(),
  baselineName: z.string(),
  candidateName: z.string(),
  passed: z.boolean(),
  regressionDetected: z.boolean(),
  summary: z.string(),
  checks: z.array(RegressionCheckSchema),
  byEvaluator: z.array(EvaluatorDiffSchema),
});
export type RegressionComparison = z.infer<typeof RegressionComparisonSchema>;
