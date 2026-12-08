import { z } from 'zod';
import { IsoDateTimeSchema, JsonObjectSchema } from './common.js';

export const RegisterAgentInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  version: z.string().trim().min(1).max(64).default('0.1.0'),
  description: z.string().trim().max(500).optional(),
  framework: z.string().trim().min(1).max(80).default('custom'),
  defaultModel: z.string().trim().min(1).max(120).optional(),
  environment: z.string().trim().min(1).max(64).default('development'),
  tags: z.array(z.string().trim().min(1).max(48)).max(25).default([]),
  metadata: JsonObjectSchema.default({}),
});
export type RegisterAgentInput = z.infer<typeof RegisterAgentInputSchema>;

export const AgentSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  name: z.string(),
  version: z.string(),
  description: z.string().nullable(),
  framework: z.string(),
  defaultModel: z.string().nullable(),
  environment: z.string(),
  tags: z.array(z.string()),
  metadata: JsonObjectSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Agent = z.infer<typeof AgentSchema>;
