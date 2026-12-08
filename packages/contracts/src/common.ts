import { z } from 'zod';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export type JsonObject = { [key: string]: JsonValue };

export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ])
);

export const JsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string(), JsonValueSchema);

export const CaptureModeSchema = z.enum(['metadata_only', 'redacted', 'full']);
export type CaptureMode = z.infer<typeof CaptureModeSchema>;

export const SpanKindSchema = z.enum(['agent', 'llm', 'tool', 'chain', 'custom']);
export type SpanKind = z.infer<typeof SpanKindSchema>;

export const TraceStatusSchema = z.enum(['running', 'ok', 'error']);
export type TraceStatus = z.infer<typeof TraceStatusSchema>;

export const SpanStatusSchema = z.enum(['ok', 'error']);
export type SpanStatus = z.infer<typeof SpanStatusSchema>;

export const SideEffectHintSchema = z.enum(['none', 'read_only', 'mutating', 'external']);
export type SideEffectHint = z.infer<typeof SideEffectHintSchema>;

export const ProviderKindSchema = z.enum([
  'openai',
  'anthropic',
  'gemini',
  'deepseek',
  'ollama',
  'openai_compatible',
]);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

export const IsoDateTimeSchema = z.string().datetime({ offset: true });

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;
