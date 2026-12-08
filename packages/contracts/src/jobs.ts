import { z } from 'zod';
import { IsoDateTimeSchema } from './common.js';
import { CreateEvaluationRunInputSchema } from './evaluation.js';
import { CreateExperimentInputSchema } from './experiment.js';

export const EVALLOOM_JOBS_QUEUE = 'evalloom-jobs';

export const AsyncJobTypeSchema = z.enum(['run_experiment', 'run_evaluation']);
export type AsyncJobType = z.infer<typeof AsyncJobTypeSchema>;

export const AsyncJobStatusSchema = z.enum(['queued', 'active', 'completed', 'failed']);
export type AsyncJobStatus = z.infer<typeof AsyncJobStatusSchema>;

export const EnqueueExperimentJobPayloadSchema = z.object({
  type: z.literal('run_experiment'),
  projectId: z.string().uuid(),
  input: CreateExperimentInputSchema,
});
export type EnqueueExperimentJobPayload = z.infer<typeof EnqueueExperimentJobPayloadSchema>;

export const EnqueueEvaluationJobPayloadSchema = z.object({
  type: z.literal('run_evaluation'),
  projectId: z.string().uuid(),
  input: CreateEvaluationRunInputSchema,
});
export type EnqueueEvaluationJobPayload = z.infer<typeof EnqueueEvaluationJobPayloadSchema>;

export const AsyncJobPayloadSchema = z.discriminatedUnion('type', [
  EnqueueExperimentJobPayloadSchema,
  EnqueueEvaluationJobPayloadSchema,
]);
export type AsyncJobPayload = z.infer<typeof AsyncJobPayloadSchema>;

export const AsyncJobResultSchema = z.object({
  resultId: z.string().uuid(),
  summary: z.string(),
});
export type AsyncJobResult = z.infer<typeof AsyncJobResultSchema>;

export const AsyncJobStateSchema = z.object({
  jobId: z.string().min(1),
  type: AsyncJobTypeSchema,
  status: AsyncJobStatusSchema,
  projectId: z.string().uuid(),
  createdAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema.nullable(),
  resultId: z.string().uuid().nullable(),
  summary: z.string().nullable(),
  errorMessage: z.string().nullable(),
  attemptsMade: z.number().int().min(0),
});
export type AsyncJobState = z.infer<typeof AsyncJobStateSchema>;
