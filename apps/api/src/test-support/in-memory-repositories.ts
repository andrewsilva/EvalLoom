import crypto from 'node:crypto';
import type {
  Agent,
  AgentMetrics,
  ApiKeySummary,
  CaptureMode,
  CreateDatasetInput,
  CreateProjectInput,
  Dataset,
  DatasetItem,
  DatasetItemInput,
  EvaluationResult,
  EvaluationRunDetail,
  EvaluationRunSummary,
  ExperimentDetail,
  ExperimentSummary,
  ExperimentVariantResult,
  ListTracesQuery,
  ListTracesResponse,
  MetricsOverview,
  MetricsOverviewQuery,
  ModelMetrics,
  Project,
  RegisterAgentInput,
  SpanRecord,
  TraceDetail,
  TraceSummary,
} from '@evalloom/contracts';
import type {
  AgentRepository,
  ApiKeyRepository,
  CreateEvaluationRunStorageParams,
  CreateExperimentStorageParams,
  EvaluationRepository,
  ExperimentRepository,
  NormalizedSpanForStorage,
  ProjectRepository,
  StoredApiKey,
  TelemetryRepository,
} from '@evalloom/core';

interface InternalTrace {
  id: string;
  projectId: string;
  agentId: string | null;
  externalTraceId: string;
  name: string;
  metadata: TraceSummary['metadata'];
}

function percentile(sortedValues: ReadonlyArray<number>, p: number): number {
  if (sortedValues.length === 0) {
    return 0;
  }
  const index = (sortedValues.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const lowerVal = sortedValues[lower] ?? 0;
  const upperVal = sortedValues[upper] ?? lowerVal;
  if (lower === upper) {
    return lowerVal;
  }
  return lowerVal + (upperVal - lowerVal) * (index - lower);
}

export class InMemoryProjectRepository implements ProjectRepository {
  private readonly items = new Map<string, Project>();

  async create(input: CreateProjectInput): Promise<Project> {
    const now = new Date().toISOString();
    const project: Project = {
      id: crypto.randomUUID(),
      name: input.name,
      slug: input.slug,
      description: input.description ?? null,
      captureMode: input.captureMode,
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(project.id, project);
    return project;
  }

  async findById(id: string): Promise<Project | null> {
    return this.items.get(id) ?? null;
  }

  async findBySlug(slug: string): Promise<Project | null> {
    for (const project of this.items.values()) {
      if (project.slug === slug) {
        return project;
      }
    }
    return null;
  }

  async list(): Promise<Project[]> {
    return [...this.items.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateCaptureMode(id: string, captureMode: CaptureMode): Promise<Project | null> {
    const existing = this.items.get(id);
    if (!existing) {
      return null;
    }
    const updated: Project = {
      ...existing,
      captureMode,
      updatedAt: new Date().toISOString(),
    };
    this.items.set(id, updated);
    return updated;
  }
}

export class InMemoryApiKeyRepository implements ApiKeyRepository {
  private readonly items = new Map<string, StoredApiKey>();

  async create(params: {
    projectId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
  }): Promise<ApiKeySummary> {
    const record: StoredApiKey = {
      id: crypto.randomUUID(),
      projectId: params.projectId,
      name: params.name,
      keyPrefix: params.keyPrefix,
      keyHash: params.keyHash,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.items.set(record.id, record);
    return toSummary(record);
  }

  async findActiveByHash(keyHash: string): Promise<StoredApiKey | null> {
    for (const record of this.items.values()) {
      if (record.keyHash === keyHash && record.revokedAt === null) {
        return record;
      }
    }
    return null;
  }

  async listByProject(projectId: string): Promise<ApiKeySummary[]> {
    return [...this.items.values()].filter((item) => item.projectId === projectId).map(toSummary);
  }

  async revoke(projectId: string, keyId: string): Promise<boolean> {
    const existing = this.items.get(keyId);
    if (!existing || existing.projectId !== projectId || existing.revokedAt !== null) {
      return false;
    }
    this.items.set(keyId, {
      ...existing,
      revokedAt: new Date().toISOString(),
    });
    return true;
  }

  async touchLastUsed(keyId: string, usedAt: Date): Promise<void> {
    const existing = this.items.get(keyId);
    if (existing) {
      this.items.set(keyId, {
        ...existing,
        lastUsedAt: usedAt.toISOString(),
      });
    }
  }
}

function toSummary(record: StoredApiKey): ApiKeySummary {
  return {
    id: record.id,
    projectId: record.projectId,
    name: record.name,
    keyPrefix: record.keyPrefix,
    lastUsedAt: record.lastUsedAt,
    revokedAt: record.revokedAt,
    createdAt: record.createdAt,
  };
}

export class InMemoryAgentRepository implements AgentRepository {
  private readonly items = new Map<string, Agent>();

  async upsert(projectId: string, input: RegisterAgentInput): Promise<Agent> {
    const existing = await this.findByNameAndVersion(projectId, input.name, input.version);
    const now = new Date().toISOString();

    if (existing) {
      const updated: Agent = {
        ...existing,
        description: input.description ?? existing.description,
        framework: input.framework,
        defaultModel: input.defaultModel ?? existing.defaultModel,
        environment: input.environment,
        tags: input.tags,
        metadata: input.metadata,
        updatedAt: now,
      };
      this.items.set(updated.id, updated);
      return updated;
    }

    const created: Agent = {
      id: crypto.randomUUID(),
      projectId,
      name: input.name,
      version: input.version,
      description: input.description ?? null,
      framework: input.framework,
      defaultModel: input.defaultModel ?? null,
      environment: input.environment,
      tags: input.tags,
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(created.id, created);
    return created;
  }

  async findById(projectId: string, agentId: string): Promise<Agent | null> {
    const agent = this.items.get(agentId);
    if (!agent || agent.projectId !== projectId) {
      return null;
    }
    return agent;
  }

  async findByNameAndVersion(
    projectId: string,
    name: string,
    version: string
  ): Promise<Agent | null> {
    for (const agent of this.items.values()) {
      if (agent.projectId === projectId && agent.name === name && agent.version === version) {
        return agent;
      }
    }
    return null;
  }

  async listByProject(projectId: string): Promise<Agent[]> {
    return [...this.items.values()].filter((agent) => agent.projectId === projectId);
  }
}

export class InMemoryTelemetryRepository implements TelemetryRepository {
  private readonly traces = new Map<string, InternalTrace>();
  private readonly traceIdByExternalKey = new Map<string, string>();
  private readonly spansByTraceId = new Map<string, SpanRecord[]>();
  private readonly seenSpanKeys = new Set<string>();

  constructor(private readonly agents: InMemoryAgentRepository) {}

  async ingestSpans(spans: ReadonlyArray<NormalizedSpanForStorage>): Promise<number> {
    let accepted = 0;

    for (const span of spans) {
      const traceKey = `${span.projectId}::${span.externalTraceId}`;
      let traceId = this.traceIdByExternalKey.get(traceKey);

      if (!traceId) {
        traceId = crypto.randomUUID();
        this.traceIdByExternalKey.set(traceKey, traceId);
        this.traces.set(traceId, {
          id: traceId,
          projectId: span.projectId,
          agentId: span.agentId,
          externalTraceId: span.externalTraceId,
          name: span.parentSpanId === null ? span.name : span.externalTraceId,
          metadata: { ...span.traceMetadata },
        });
        this.spansByTraceId.set(traceId, []);
      } else {
        const existingTrace = this.traces.get(traceId);
        if (existingTrace) {
          if (span.parentSpanId === null) {
            existingTrace.name = span.name;
          }
          if (!existingTrace.agentId && span.agentId) {
            existingTrace.agentId = span.agentId;
          }
          existingTrace.metadata = {
            ...existingTrace.metadata,
            ...span.traceMetadata,
          };
        }
      }

      const spanKey = `${span.projectId}::${span.externalTraceId}::${span.externalSpanId}`;
      if (this.seenSpanKeys.has(spanKey)) {
        // Idempotent duplicate handling: acknowledge without duplicating stored spans.
        accepted += 1;
        continue;
      }

      this.seenSpanKeys.add(spanKey);
      const record: SpanRecord = {
        id: crypto.randomUUID(),
        traceId,
        projectId: span.projectId,
        externalSpanId: span.externalSpanId,
        parentSpanId: span.parentSpanId,
        name: span.name,
        kind: span.kind,
        status: span.status,
        provider: span.provider,
        model: span.model,
        startedAt: span.startedAt.toISOString(),
        endedAt: span.endedAt.toISOString(),
        durationMs: span.durationMs,
        retryCount: span.retryCount,
        inputTokens: span.inputTokens,
        outputTokens: span.outputTokens,
        cachedInputTokens: span.cachedInputTokens,
        estimatedCostUsd: span.estimatedCostUsd,
        pricingVersion: span.pricingVersion,
        sideEffectHint: span.sideEffectHint,
        attributes: span.attributes,
        inputPayload: span.inputPayload,
        outputPayload: span.outputPayload,
        errorDetails: span.errorDetails,
      };

      this.spansByTraceId.get(traceId)?.push(record);
      accepted += 1;
    }

    return accepted;
  }

  async listTraces(projectId: string, query: ListTracesQuery): Promise<ListTracesResponse> {
    const summaries = await this.computeFilteredTraceSummaries(projectId, query);
    const total = summaries.length;
    const items = summaries.slice(query.offset, query.offset + query.limit);

    return {
      items,
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async getTraceDetail(projectId: string, traceId: string): Promise<TraceDetail | null> {
    const trace = this.traces.get(traceId);
    if (!trace || trace.projectId !== projectId) {
      return null;
    }

    const spans = this.spansByTraceId.get(traceId) ?? [];
    const summary = await this.buildTraceSummary(trace, spans);

    return {
      ...summary,
      spans: [...spans].sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    };
  }

  async getMetricsOverview(
    projectId: string,
    query: MetricsOverviewQuery
  ): Promise<MetricsOverview> {
    const summaries = await this.computeFilteredTraceSummaries(projectId, query);

    const totalTraces = summaries.length;
    const okTraces = summaries.filter((t) => t.status === 'ok').length;
    const errorTraces = summaries.filter((t) => t.status === 'error').length;
    const runningTraces = summaries.filter((t) => t.status === 'running').length;

    const durations = summaries.map((t) => t.durationMs).sort((a, b) => a - b);
    const totalDuration = durations.reduce((acc, value) => acc + value, 0);

    const traceIdSet = new Set(summaries.map((t) => t.id));
    const spans: SpanRecord[] = [];
    for (const traceId of traceIdSet) {
      spans.push(...(this.spansByTraceId.get(traceId) ?? []));
    }

    const toolSpans = spans.filter((s) => s.kind === 'tool');
    const toolOkSpans = toolSpans.filter((s) => s.status === 'ok').length;

    const modelMap = new Map<
      string,
      {
        provider: string;
        model: string;
        spanCount: number;
        errorCount: number;
        totalDurationMs: number;
        inputTokens: number;
        outputTokens: number;
        estimatedCostUsd: number;
      }
    >();

    for (const span of spans) {
      if (!span.model) {
        continue;
      }
      const provider = span.provider ?? 'unknown';
      const key = `${provider}::${span.model}`;
      const existing = modelMap.get(key) ?? {
        provider,
        model: span.model,
        spanCount: 0,
        errorCount: 0,
        totalDurationMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      };
      existing.spanCount += 1;
      if (span.status === 'error') {
        existing.errorCount += 1;
      }
      existing.totalDurationMs += span.durationMs;
      existing.inputTokens += span.inputTokens;
      existing.outputTokens += span.outputTokens;
      existing.estimatedCostUsd += span.estimatedCostUsd;
      modelMap.set(key, existing);
    }

    const byModel: ModelMetrics[] = [...modelMap.values()].map((item) => ({
      provider: item.provider,
      model: item.model,
      spanCount: item.spanCount,
      errorCount: item.errorCount,
      avgDurationMs: item.spanCount > 0 ? item.totalDurationMs / item.spanCount : 0,
      inputTokens: item.inputTokens,
      outputTokens: item.outputTokens,
      estimatedCostUsd: Number(item.estimatedCostUsd.toFixed(6)),
    }));

    const agentMap = new Map<
      string,
      {
        agentId: string | null;
        agentName: string;
        traceCount: number;
        errorCount: number;
        totalDurationMs: number;
        estimatedCostUsd: number;
      }
    >();

    for (const trace of summaries) {
      const key = trace.agentId ?? '__unassigned__';
      const existing = agentMap.get(key) ?? {
        agentId: trace.agentId,
        agentName: trace.agentName ?? 'unassigned',
        traceCount: 0,
        errorCount: 0,
        totalDurationMs: 0,
        estimatedCostUsd: 0,
      };
      existing.traceCount += 1;
      if (trace.status === 'error') {
        existing.errorCount += 1;
      }
      existing.totalDurationMs += trace.durationMs;
      existing.estimatedCostUsd += trace.estimatedCostUsd;
      agentMap.set(key, existing);
    }

    const byAgent: AgentMetrics[] = [...agentMap.values()].map((item) => ({
      agentId: item.agentId,
      agentName: item.agentName,
      traceCount: item.traceCount,
      errorCount: item.errorCount,
      successRate: item.traceCount > 0 ? (item.traceCount - item.errorCount) / item.traceCount : 0,
      avgDurationMs: item.traceCount > 0 ? item.totalDurationMs / item.traceCount : 0,
      estimatedCostUsd: Number(item.estimatedCostUsd.toFixed(6)),
    }));

    return {
      totalTraces,
      okTraces,
      errorTraces,
      runningTraces,
      successRate: totalTraces > 0 ? okTraces / totalTraces : 0,
      errorRate: totalTraces > 0 ? errorTraces / totalTraces : 0,
      avgDurationMs: totalTraces > 0 ? totalDuration / totalTraces : 0,
      p50DurationMs: percentile(durations, 0.5),
      p95DurationMs: percentile(durations, 0.95),
      p99DurationMs: percentile(durations, 0.99),
      totalInputTokens: summaries.reduce((acc, t) => acc + t.totalInputTokens, 0),
      totalOutputTokens: summaries.reduce((acc, t) => acc + t.totalOutputTokens, 0),
      totalCachedInputTokens: summaries.reduce((acc, t) => acc + t.totalCachedInputTokens, 0),
      totalEstimatedCostUsd: Number(
        summaries.reduce((acc, t) => acc + t.estimatedCostUsd, 0).toFixed(6)
      ),
      toolSpanCount: toolSpans.length,
      toolSuccessRate: toolSpans.length > 0 ? toolOkSpans / toolSpans.length : 0,
      byModel,
      byAgent,
    };
  }

  private async computeFilteredTraceSummaries(
    projectId: string,
    query: Pick<ListTracesQuery, 'agentId' | 'status' | 'from' | 'to'>
  ): Promise<TraceSummary[]> {
    const results: TraceSummary[] = [];

    for (const trace of this.traces.values()) {
      if (trace.projectId !== projectId) {
        continue;
      }
      const spans = this.spansByTraceId.get(trace.id) ?? [];
      if (spans.length === 0) {
        continue;
      }

      const summary = await this.buildTraceSummary(trace, spans);

      if (query.agentId && summary.agentId !== query.agentId) {
        continue;
      }
      if (query.status && summary.status !== query.status) {
        continue;
      }
      if (query.from && new Date(summary.startedAt).getTime() < new Date(query.from).getTime()) {
        continue;
      }
      if (query.to && new Date(summary.startedAt).getTime() > new Date(query.to).getTime()) {
        continue;
      }

      results.push(summary);
    }

    return results.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  private async buildTraceSummary(
    trace: InternalTrace,
    spans: ReadonlyArray<SpanRecord>
  ): Promise<TraceSummary> {
    const startTimes = spans.map((s) => new Date(s.startedAt).getTime());
    const endTimes = spans.map((s) => new Date(s.endedAt).getTime());
    const minStart = startTimes.length > 0 ? Math.min(...startTimes) : Date.now();
    const maxEnd = endTimes.length > 0 ? Math.max(...endTimes) : minStart;

    const firstError = spans.find((s) => s.status === 'error');
    const agent = trace.agentId ? await this.agents.findById(trace.projectId, trace.agentId) : null;

    return {
      id: trace.id,
      projectId: trace.projectId,
      agentId: trace.agentId,
      agentName: agent?.name ?? null,
      externalTraceId: trace.externalTraceId,
      name: trace.name,
      status: firstError ? 'error' : 'ok',
      startedAt: new Date(minStart).toISOString(),
      endedAt: new Date(maxEnd).toISOString(),
      durationMs: Math.max(0, maxEnd - minStart),
      totalInputTokens: spans.reduce((acc, s) => acc + s.inputTokens, 0),
      totalOutputTokens: spans.reduce((acc, s) => acc + s.outputTokens, 0),
      totalCachedInputTokens: spans.reduce((acc, s) => acc + s.cachedInputTokens, 0),
      estimatedCostUsd: Number(spans.reduce((acc, s) => acc + s.estimatedCostUsd, 0).toFixed(6)),
      spanCount: spans.length,
      errorMessage: firstError?.errorDetails?.message ?? null,
      metadata: trace.metadata,
    };
  }
}

export class InMemoryEvaluationRepository implements EvaluationRepository {
  private readonly datasets = new Map<string, Omit<Dataset, 'itemCount'>>();
  private readonly itemsByDataset = new Map<string, DatasetItem[]>();
  private readonly runs = new Map<string, EvaluationRunSummary>();
  private readonly resultsByRun = new Map<string, EvaluationResult[]>();

  async createDataset(projectId: string, input: CreateDatasetInput): Promise<Dataset> {
    const now = new Date().toISOString();
    const dataset: Omit<Dataset, 'itemCount'> = {
      id: crypto.randomUUID(),
      projectId,
      name: input.name,
      description: input.description ?? null,
      version: input.version,
      tags: input.tags,
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now,
    };
    this.datasets.set(dataset.id, dataset);
    this.itemsByDataset.set(dataset.id, []);
    return { ...dataset, itemCount: 0 };
  }

  async findDatasetById(projectId: string, datasetId: string): Promise<Dataset | null> {
    const dataset = this.datasets.get(datasetId);
    if (!dataset || dataset.projectId !== projectId) {
      return null;
    }
    return { ...dataset, itemCount: this.itemsByDataset.get(datasetId)?.length ?? 0 };
  }

  async findDatasetByNameAndVersion(
    projectId: string,
    name: string,
    version: string
  ): Promise<Dataset | null> {
    for (const dataset of this.datasets.values()) {
      if (dataset.projectId === projectId && dataset.name === name && dataset.version === version) {
        return { ...dataset, itemCount: this.itemsByDataset.get(dataset.id)?.length ?? 0 };
      }
    }
    return null;
  }

  async listDatasets(projectId: string): Promise<Dataset[]> {
    return [...this.datasets.values()]
      .filter((d) => d.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((d) => ({ ...d, itemCount: this.itemsByDataset.get(d.id)?.length ?? 0 }));
  }

  async addDatasetItems(
    projectId: string,
    datasetId: string,
    items: ReadonlyArray<DatasetItemInput>
  ): Promise<DatasetItem[]> {
    const bucket = this.itemsByDataset.get(datasetId) ?? [];
    const now = new Date().toISOString();
    const created: DatasetItem[] = items.map((item) => ({
      id: crypto.randomUUID(),
      datasetId,
      projectId,
      input: item.input,
      expectedOutput: item.expectedOutput ?? null,
      expectedToolCalls: item.expectedToolCalls,
      context: item.context ?? null,
      scenario: item.scenario ?? null,
      tags: item.tags,
      metadata: item.metadata,
      sourceTraceId: item.sourceTraceId ?? null,
      createdAt: now,
    }));
    bucket.push(...created);
    this.itemsByDataset.set(datasetId, bucket);
    const dataset = this.datasets.get(datasetId);
    if (dataset) {
      this.datasets.set(datasetId, { ...dataset, updatedAt: now });
    }
    return created;
  }

  async listDatasetItems(projectId: string, datasetId: string): Promise<DatasetItem[]> {
    const dataset = this.datasets.get(datasetId);
    if (!dataset || dataset.projectId !== projectId) {
      return [];
    }
    return [...(this.itemsByDataset.get(datasetId) ?? [])];
  }

  async createRunWithResults(params: CreateEvaluationRunStorageParams): Promise<EvaluationRunDetail> {
    const now = new Date().toISOString();
    if (params.isBaseline) {
      for (const [id, existing] of this.runs.entries()) {
        if (existing.projectId === params.projectId && existing.datasetId === params.datasetId) {
          this.runs.set(id, { ...existing, isBaseline: false });
        }
      }
    }

    const dataset = this.datasets.get(params.datasetId);
    const runId = crypto.randomUUID();
    const summary: EvaluationRunSummary = {
      id: runId,
      projectId: params.projectId,
      datasetId: params.datasetId,
      datasetName: dataset?.name ?? 'unknown',
      name: params.name,
      status: params.status,
      agentName: params.agentName,
      agentVersion: params.agentVersion,
      provider: params.provider,
      model: params.model,
      promptVersion: params.promptVersion,
      isBaseline: params.isBaseline,
      totalItems: params.totalItems,
      totalEvaluations: params.totalEvaluations,
      passedEvaluations: params.passedEvaluations,
      passRate: params.passRate,
      avgScore: params.avgScore,
      avgDurationMs: params.avgDurationMs,
      totalEstimatedCostUsd: params.totalEstimatedCostUsd,
      evaluators: params.evaluators,
      metadata: params.metadata,
      createdAt: now,
    };

    const results: EvaluationResult[] = params.results.map((r) => ({
      id: crypto.randomUUID(),
      runId,
      datasetItemId: r.datasetItemId,
      traceId: r.traceId,
      evaluatorName: r.evaluatorName,
      evaluatorType: r.evaluatorType,
      evaluatorVersion: r.evaluatorVersion,
      passed: r.passed,
      score: r.score,
      reason: r.reason,
      durationMs: r.durationMs,
      estimatedCostUsd: r.estimatedCostUsd,
      details: r.details,
      createdAt: now,
    }));

    this.runs.set(runId, summary);
    this.resultsByRun.set(runId, results);

    return {
      ...summary,
      results,
    };
  }

  async listRuns(projectId: string, datasetId?: string): Promise<EvaluationRunSummary[]> {
    return [...this.runs.values()]
      .filter((r) => r.projectId === projectId && (!datasetId || r.datasetId === datasetId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getRunDetail(projectId: string, runId: string): Promise<EvaluationRunDetail | null> {
    const run = this.runs.get(runId);
    if (!run || run.projectId !== projectId) {
      return null;
    }
    return {
      ...run,
      results: [...(this.resultsByRun.get(runId) ?? [])],
    };
  }

  async setBaseline(projectId: string, runId: string): Promise<EvaluationRunSummary | null> {
    const target = this.runs.get(runId);
    if (!target || target.projectId !== projectId) {
      return null;
    }

    for (const [id, existing] of this.runs.entries()) {
      if (existing.projectId === projectId && existing.datasetId === target.datasetId) {
        this.runs.set(id, { ...existing, isBaseline: id === runId });
      }
    }

    return this.runs.get(runId) ?? null;
  }
}

export class InMemoryExperimentRepository implements ExperimentRepository {
  private readonly experiments = new Map<string, Omit<ExperimentSummary, 'datasetName'>>();
  private readonly variantsByExperiment = new Map<string, ExperimentVariantResult[]>();

  constructor(private readonly evaluations: InMemoryEvaluationRepository) {}

  async createExperimentWithVariants(
    params: CreateExperimentStorageParams
  ): Promise<ExperimentDetail> {
    const now = new Date().toISOString();
    const experimentId = crypto.randomUUID();

    const variants: ExperimentVariantResult[] = params.variants.map((v) => ({
      id: crypto.randomUUID(),
      experimentId,
      variantName: v.variantName,
      provider: v.provider,
      model: v.model,
      evaluationRunId: v.evaluationRunId,
      passRate: v.passRate,
      avgScore: v.avgScore,
      avgDurationMs: v.avgDurationMs,
      totalInputTokens: v.totalInputTokens,
      totalOutputTokens: v.totalOutputTokens,
      totalEstimatedCostUsd: v.totalEstimatedCostUsd,
      errorCount: v.errorCount,
      config: v.config,
    }));

    const record: Omit<ExperimentSummary, 'datasetName'> = {
      id: experimentId,
      projectId: params.projectId,
      datasetId: params.datasetId,
      name: params.name,
      description: params.description,
      status: params.status,
      variantCount: variants.length,
      highlights: params.highlights,
      metadata: params.metadata,
      createdAt: now,
    };

    this.experiments.set(experimentId, record);
    this.variantsByExperiment.set(experimentId, variants);

    const dataset = await this.evaluations.findDatasetById(params.projectId, params.datasetId);

    return {
      ...record,
      datasetName: dataset?.name ?? 'unknown',
      variants,
    };
  }

  async listExperiments(projectId: string): Promise<ExperimentSummary[]> {
    const items: ExperimentSummary[] = [];
    for (const exp of this.experiments.values()) {
      if (exp.projectId !== projectId) {
        continue;
      }
      const dataset = await this.evaluations.findDatasetById(projectId, exp.datasetId);
      items.push({
        ...exp,
        datasetName: dataset?.name ?? 'unknown',
      });
    }
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getExperimentDetail(
    projectId: string,
    experimentId: string
  ): Promise<ExperimentDetail | null> {
    const exp = this.experiments.get(experimentId);
    if (!exp || exp.projectId !== projectId) {
      return null;
    }
    const dataset = await this.evaluations.findDatasetById(projectId, exp.datasetId);
    return {
      ...exp,
      datasetName: dataset?.name ?? 'unknown',
      variants: [...(this.variantsByExperiment.get(experimentId) ?? [])],
    };
  }
}
