import {
  GEN_AI_ATTRIBUTES,
  type IngestBatchRequest,
  type IngestBatchResponse,
  type JsonObject,
  type ListTracesQuery,
  type ListTracesResponse,
  type MetricsOverview,
  type MetricsOverviewQuery,
  type Project,
  type TraceDetail,
} from '@evalloom/contracts';
import { NotFoundError } from '../errors.js';
import type {
  AgentRepository,
  NormalizedSpanForStorage,
  TelemetryRepository,
} from '../ports/repositories.js';
import { estimateSpanCost } from '../pricing/model-pricing.js';
import {
  sanitizeAttributes,
  sanitizePayload,
  sanitizeSpanError,
} from '../privacy/redactor.js';

export interface TelemetryServiceDeps {
  agents: AgentRepository;
  telemetry: TelemetryRepository;
}

export class TelemetryService {
  constructor(private readonly deps: TelemetryServiceDeps) {}

  async ingestBatch(
    project: Project,
    batch: IngestBatchRequest
  ): Promise<IngestBatchResponse> {
    const agentIdCache = new Map<string, string>();
    const normalizedSpans: NormalizedSpanForStorage[] = [];

    for (const span of batch.spans) {
      let agentId: string | null = null;
      if (span.agentName) {
        const version = span.agentVersion ?? '0.1.0';
        const cacheKey = `${span.agentName}::${version}`;
        const cached = agentIdCache.get(cacheKey);
        if (cached) {
          agentId = cached;
        } else {
          const agent = await this.deps.agents.upsert(project.id, {
            name: span.agentName,
            version,
            framework: 'custom',
            environment: 'development',
            defaultModel: span.model,
            tags: [],
            metadata: {},
          });
          agentIdCache.set(cacheKey, agent.id);
          agentId = agent.id;
        }
      }

      const startedAt = new Date(span.startedAt);
      const endedAt = new Date(span.endedAt);
      const computedDuration = Math.max(0, endedAt.getTime() - startedAt.getTime());
      const durationMs = span.durationMs ?? computedDuration;

      const inputTokens = span.usage?.inputTokens ?? 0;
      const outputTokens = span.usage?.outputTokens ?? 0;
      const cachedInputTokens = span.usage?.cachedInputTokens ?? 0;

      const cost = estimateSpanCost({
        provider: span.provider,
        model: span.model,
        inputTokens,
        outputTokens,
        cachedInputTokens,
      });

      const enrichedAttributes: JsonObject = {
        ...span.attributes,
      };
      if (span.provider && !(GEN_AI_ATTRIBUTES.SYSTEM in enrichedAttributes)) {
        enrichedAttributes[GEN_AI_ATTRIBUTES.SYSTEM] = span.provider;
      }
      if (span.model && !(GEN_AI_ATTRIBUTES.REQUEST_MODEL in enrichedAttributes)) {
        enrichedAttributes[GEN_AI_ATTRIBUTES.REQUEST_MODEL] = span.model;
      }
      if (inputTokens > 0 && !(GEN_AI_ATTRIBUTES.USAGE_INPUT_TOKENS in enrichedAttributes)) {
        enrichedAttributes[GEN_AI_ATTRIBUTES.USAGE_INPUT_TOKENS] = inputTokens;
      }
      if (outputTokens > 0 && !(GEN_AI_ATTRIBUTES.USAGE_OUTPUT_TOKENS in enrichedAttributes)) {
        enrichedAttributes[GEN_AI_ATTRIBUTES.USAGE_OUTPUT_TOKENS] = outputTokens;
      }

      normalizedSpans.push({
        projectId: project.id,
        agentId,
        externalTraceId: span.externalTraceId,
        externalSpanId: span.externalSpanId,
        parentSpanId: span.parentSpanId ?? null,
        name: span.name,
        kind: span.kind,
        status: span.error ? 'error' : span.status,
        provider: span.provider ?? null,
        model: span.model ?? null,
        startedAt,
        endedAt,
        durationMs,
        retryCount: span.retryCount,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        estimatedCostUsd: cost.estimatedCostUsd,
        pricingVersion: cost.pricingVersion,
        sideEffectHint: span.sideEffectHint ?? null,
        attributes: sanitizeAttributes(enrichedAttributes, project.captureMode),
        inputPayload: sanitizePayload(span.input, { captureMode: project.captureMode }),
        outputPayload: sanitizePayload(span.output, { captureMode: project.captureMode }),
        errorDetails: sanitizeSpanError(span.error, project.captureMode),
        traceMetadata: sanitizeAttributes(span.traceMetadata ?? {}, project.captureMode),
      });
    }

    const accepted = await this.deps.telemetry.ingestSpans(normalizedSpans);

    return {
      accepted,
      rejected: Math.max(0, batch.spans.length - accepted),
      errors: [],
    };
  }

  async listTraces(projectId: string, query: ListTracesQuery): Promise<ListTracesResponse> {
    return this.deps.telemetry.listTraces(projectId, query);
  }

  async getTraceDetail(projectId: string, traceId: string): Promise<TraceDetail> {
    const detail = await this.deps.telemetry.getTraceDetail(projectId, traceId);
    if (!detail) {
      throw new NotFoundError(`Trace "${traceId}" not found`);
    }
    return detail;
  }

  async getMetricsOverview(
    projectId: string,
    query: MetricsOverviewQuery
  ): Promise<MetricsOverview> {
    return this.deps.telemetry.getMetricsOverview(projectId, query);
  }
}
