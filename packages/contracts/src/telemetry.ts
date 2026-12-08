import { z } from 'zod';
import {
  IsoDateTimeSchema,
  JsonObjectSchema,
  JsonValueSchema,
  PaginationQuerySchema,
  SideEffectHintSchema,
  SpanKindSchema,
  SpanStatusSchema,
  TraceStatusSchema,
} from './common.js';
import { SpanAttributesSchema } from './genai-attributes.js';

export const TokenUsageSchema = z.object({
  inputTokens: z.number().int().min(0).default(0),
  outputTokens: z.number().int().min(0).default(0),
  cachedInputTokens: z.number().int().min(0).default(0),
});
export type TokenUsage = z.infer<typeof TokenUsageSchema>;

export const SpanErrorSchema = z.object({
  name: z.string().min(1).max(120).default('Error'),
  message: z.string().min(1).max(2000),
  code: z.string().max(120).optional(),
  stack: z.string().max(8000).optional(),
  retryable: z.boolean().optional(),
});
export type SpanError = z.infer<typeof SpanErrorSchema>;

export const IngestSpanSchema = z
  .object({
    externalTraceId: z.string().trim().min(1).max(128),
    externalSpanId: z.string().trim().min(1).max(128),
    parentSpanId: z.string().trim().min(1).max(128).nullable().optional(),
    agentName: z.string().trim().min(1).max(120).optional(),
    agentVersion: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(200),
    kind: SpanKindSchema.default('custom'),
    status: SpanStatusSchema.default('ok'),
    provider: z.string().trim().min(1).max(80).optional(),
    model: z.string().trim().min(1).max(120).optional(),
    startedAt: IsoDateTimeSchema,
    endedAt: IsoDateTimeSchema,
    durationMs: z.number().int().min(0).optional(),
    retryCount: z.number().int().min(0).max(100).default(0),
    usage: TokenUsageSchema.optional(),
    attributes: SpanAttributesSchema.default({}),
    input: JsonValueSchema.optional(),
    output: JsonValueSchema.optional(),
    error: SpanErrorSchema.optional(),
    sideEffectHint: SideEffectHintSchema.optional(),
    traceMetadata: JsonObjectSchema.optional(),
  })
  .refine((span) => new Date(span.endedAt).getTime() >= new Date(span.startedAt).getTime(), {
    message: 'endedAt must be greater than or equal to startedAt',
    path: ['endedAt'],
  });
export type IngestSpan = z.infer<typeof IngestSpanSchema>;

export const IngestBatchRequestSchema = z.object({
  spans: z.array(IngestSpanSchema).min(1).max(500),
});
export type IngestBatchRequest = z.infer<typeof IngestBatchRequestSchema>;

export const IngestBatchErrorSchema = z.object({
  index: z.number().int().min(0),
  externalSpanId: z.string().optional(),
  reason: z.string(),
});

export const IngestBatchResponseSchema = z.object({
  accepted: z.number().int().min(0),
  rejected: z.number().int().min(0),
  errors: z.array(IngestBatchErrorSchema),
});
export type IngestBatchResponse = z.infer<typeof IngestBatchResponseSchema>;

export const TraceSummarySchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  agentId: z.string().uuid().nullable(),
  agentName: z.string().nullable(),
  externalTraceId: z.string(),
  name: z.string(),
  status: TraceStatusSchema,
  startedAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema.nullable(),
  durationMs: z.number().int().min(0),
  totalInputTokens: z.number().int().min(0),
  totalOutputTokens: z.number().int().min(0),
  totalCachedInputTokens: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  spanCount: z.number().int().min(0),
  errorMessage: z.string().nullable(),
  metadata: JsonObjectSchema,
});
export type TraceSummary = z.infer<typeof TraceSummarySchema>;

export const SpanRecordSchema = z.object({
  id: z.string().uuid(),
  traceId: z.string().uuid(),
  projectId: z.string().uuid(),
  externalSpanId: z.string(),
  parentSpanId: z.string().nullable(),
  name: z.string(),
  kind: SpanKindSchema,
  status: SpanStatusSchema,
  provider: z.string().nullable(),
  model: z.string().nullable(),
  startedAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema,
  durationMs: z.number().int().min(0),
  retryCount: z.number().int().min(0),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  cachedInputTokens: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  pricingVersion: z.string().nullable(),
  sideEffectHint: SideEffectHintSchema.nullable(),
  attributes: SpanAttributesSchema,
  inputPayload: JsonValueSchema.nullable(),
  outputPayload: JsonValueSchema.nullable(),
  errorDetails: SpanErrorSchema.nullable(),
});
export type SpanRecord = z.infer<typeof SpanRecordSchema>;

export interface SpanTreeNode extends SpanRecord {
  children: SpanTreeNode[];
}

export const TraceDetailSchema = TraceSummarySchema.extend({
  spans: z.array(SpanRecordSchema),
});
export type TraceDetail = z.infer<typeof TraceDetailSchema>;

export const ListTracesQuerySchema = PaginationQuerySchema.extend({
  agentId: z.string().uuid().optional(),
  status: TraceStatusSchema.optional(),
  from: IsoDateTimeSchema.optional(),
  to: IsoDateTimeSchema.optional(),
});
export type ListTracesQuery = z.infer<typeof ListTracesQuerySchema>;

export const ListTracesResponseSchema = z.object({
  items: z.array(TraceSummarySchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});
export type ListTracesResponse = z.infer<typeof ListTracesResponseSchema>;
