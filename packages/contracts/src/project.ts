import { z } from 'zod';
import { CaptureModeSchema, IsoDateTimeSchema } from './common.js';

export const ProjectSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens');

export const CreateProjectInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: ProjectSlugSchema,
  description: z.string().trim().max(500).optional(),
  captureMode: CaptureModeSchema.default('redacted'),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const ProjectSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  captureMode: CaptureModeSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Project = z.infer<typeof ProjectSchema>;

export const CreateApiKeyInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
});
export type CreateApiKeyInput = z.infer<typeof CreateApiKeyInputSchema>;

export const ApiKeySummarySchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  name: z.string(),
  keyPrefix: z.string(),
  lastUsedAt: IsoDateTimeSchema.nullable(),
  revokedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type ApiKeySummary = z.infer<typeof ApiKeySummarySchema>;

export const CreatedApiKeySchema = ApiKeySummarySchema.extend({
  rawKey: z.string().min(16),
});
export type CreatedApiKey = z.infer<typeof CreatedApiKeySchema>;
