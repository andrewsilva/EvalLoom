import {
  AgentSchema,
  ApiKeySummarySchema,
  DatasetItemSchema,
  DatasetSchema,
  EvaluationRunSummarySchema,
  ExperimentSummarySchema,
  ProjectSchema,
  ProviderCatalogEntrySchema,
  SpanRecordSchema,
  TraceDetailSchema,
  type SpanTreeNode,
} from '@evalloom/contracts';
import { z } from 'zod';

export const ProjectIdParamsSchema = z.object({
  projectId: z.string().uuid(),
});

export const ApiKeyIdParamsSchema = z.object({
  projectId: z.string().uuid(),
  keyId: z.string().uuid(),
});

export const TraceIdParamsSchema = z.object({
  traceId: z.string().uuid(),
});

export const ProjectTraceParamsSchema = z.object({
  projectId: z.string().uuid(),
  traceId: z.string().uuid(),
});

export const ProjectDatasetParamsSchema = z.object({
  projectId: z.string().uuid(),
  datasetId: z.string().uuid(),
});

export const ProjectRunParamsSchema = z.object({
  projectId: z.string().uuid(),
  runId: z.string().uuid(),
});

export const ProjectExperimentParamsSchema = z.object({
  projectId: z.string().uuid(),
  experimentId: z.string().uuid(),
});

export const ProjectJobParamsSchema = z.object({
  projectId: z.string().uuid(),
  jobId: z.string().trim().min(1).max(128),
});

export const ListRunsQuerySchema = z.object({
  datasetId: z.string().uuid().optional(),
});

export const ErrorDetailSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(ErrorDetailSchema).optional(),
  }),
});

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('evalloom-api'),
  version: z.string(),
  timestamp: z.string().datetime({ offset: true }),
});

export const ReadinessResponseSchema = z.object({
  status: z.enum(['ready', 'unavailable']),
  database: z.enum(['up', 'down']),
  timestamp: z.string().datetime({ offset: true }),
});

export const ProjectListResponseSchema = z.object({
  items: z.array(ProjectSchema),
});

export const ApiKeyListResponseSchema = z.object({
  items: z.array(ApiKeySummarySchema),
});

export const AgentListResponseSchema = z.object({
  items: z.array(AgentSchema),
});

export const DatasetListResponseSchema = z.object({
  items: z.array(DatasetSchema),
});

export const DatasetItemListResponseSchema = z.object({
  items: z.array(DatasetItemSchema),
});

export const EvaluationRunListResponseSchema = z.object({
  items: z.array(EvaluationRunSummarySchema),
});

export const ProviderCatalogResponseSchema = z.object({
  items: z.array(ProviderCatalogEntrySchema),
});

export const ExperimentListResponseSchema = z.object({
  items: z.array(ExperimentSummarySchema),
});

export const SpanTreeNodeSchema: z.ZodType<SpanTreeNode> = z.lazy(() =>
  SpanRecordSchema.extend({
    children: z.array(SpanTreeNodeSchema),
  })
);

export const TraceDetailWithTreeSchema = TraceDetailSchema.extend({
  spanTree: z.array(SpanTreeNodeSchema),
});
export type TraceDetailWithTree = z.infer<typeof TraceDetailWithTreeSchema>;
