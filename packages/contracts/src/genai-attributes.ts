import { z } from 'zod';
import { JsonValueSchema } from './common.js';

/**
 * OpenTelemetry GenAI Semantic Convention attribute keys (gen_ai.* and mcp.*).
 * Aligned with OpenTelemetry GenAI working group conventions.
 */
export const GEN_AI_ATTRIBUTES = {
  SYSTEM: 'gen_ai.system',
  OPERATION_NAME: 'gen_ai.operation.name',
  REQUEST_MODEL: 'gen_ai.request.model',
  RESPONSE_MODEL: 'gen_ai.response.model',
  REQUEST_TEMPERATURE: 'gen_ai.request.temperature',
  REQUEST_MAX_TOKENS: 'gen_ai.request.max_tokens',
  USAGE_INPUT_TOKENS: 'gen_ai.usage.input_tokens',
  USAGE_OUTPUT_TOKENS: 'gen_ai.usage.output_tokens',
  USAGE_CACHED_INPUT_TOKENS: 'gen_ai.usage.cached_input_tokens',
  RESPONSE_FINISH_REASONS: 'gen_ai.response.finish_reasons',
  AGENT_NAME: 'gen_ai.agent.name',
  AGENT_ID: 'gen_ai.agent.id',
  TOOL_NAME: 'gen_ai.tool.name',
  TOOL_CALL_ID: 'gen_ai.tool.call.id',
  TOOL_TYPE: 'gen_ai.tool.type',
  MCP_SERVER_NAME: 'mcp.server.name',
  MCP_METHOD_NAME: 'mcp.method.name',
} as const;

export const SpanAttributesSchema = z.record(z.string().min(1).max(128), JsonValueSchema);
export type SpanAttributes = z.infer<typeof SpanAttributesSchema>;
