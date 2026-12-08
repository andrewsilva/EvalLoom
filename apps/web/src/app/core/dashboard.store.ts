import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  Agent,
  ApiKeySummary,
  CreateDatasetInput,
  CreateExperimentInput,
  CreateProjectInput,
  CreatedApiKey,
  Dataset,
  EvaluationRunDetail,
  EvaluationRunSummary,
  ExperimentDetail,
  ExperimentSummary,
  ListTracesResponse,
  MetricsOverview,
  Project,
  ProviderCatalogEntry,
  RegisterAgentInput,
  RegressionComparison,
  ReplayTraceInput,
  TraceReplayResult,
  TraceStatus,
} from '@evalloom/contracts';
import { ApiClientService, type TraceDetailWithTree } from './api-client.service';

export interface TraceFiltersState {
  status: TraceStatus | '';
  agentId: string;
  search: string;
  limit: number;
  offset: number;
}

@Injectable({ providedIn: 'root' })
export class DashboardStore {
  private readonly api = inject(ApiClientService);

  readonly apiHealthy = signal<boolean | null>(null);
  readonly apiVersion = signal<string>('');
  readonly loading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly projects = signal<Project[]>([]);
  readonly activeProjectId = signal<string | null>(null);

  readonly metrics = signal<MetricsOverview | null>(null);
  readonly tracesPage = signal<ListTracesResponse>({
    items: [],
    total: 0,
    limit: 25,
    offset: 0,
  });
  readonly agents = signal<Agent[]>([]);
  readonly apiKeys = signal<ApiKeySummary[]>([]);
  readonly newlyCreatedKey = signal<CreatedApiKey | null>(null);
  readonly datasets = signal<Dataset[]>([]);
  readonly evaluationRuns = signal<EvaluationRunSummary[]>([]);
  readonly selectedEvaluationRun = signal<EvaluationRunDetail | null>(null);
  readonly regressionComparison = signal<RegressionComparison | null>(null);
  readonly providers = signal<ProviderCatalogEntry[]>([]);
  readonly experiments = signal<ExperimentSummary[]>([]);
  readonly selectedExperiment = signal<ExperimentDetail | null>(null);

  readonly selectedTrace = signal<TraceDetailWithTree | null>(null);
  readonly loadingTraceDetail = signal<boolean>(false);
  readonly replayResult = signal<TraceReplayResult | null>(null);
  readonly replayingTrace = signal<boolean>(false);

  readonly traceFilters = signal<TraceFiltersState>({
    status: '',
    agentId: '',
    search: '',
    limit: 25,
    offset: 0,
  });

  readonly activeProject = computed<Project | null>(() => {
    const id = this.activeProjectId();
    return this.projects().find((p) => p.id === id) ?? null;
  });

  readonly filteredTraces = computed(() => {
    const query = this.traceFilters().search.trim().toLowerCase();
    const items = this.tracesPage().items;
    if (!query) {
      return items;
    }
    return items.filter(
      (trace) =>
        trace.name.toLowerCase().includes(query) ||
        trace.externalTraceId.toLowerCase().includes(query) ||
        (trace.agentName?.toLowerCase().includes(query) ?? false) ||
        (trace.errorMessage?.toLowerCase().includes(query) ?? false)
    );
  });

  async initialize(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const health = await this.api.getHealth();
      this.apiHealthy.set(health.status === 'ok');
      this.apiVersion.set(health.version);
    } catch {
      this.apiHealthy.set(false);
    }

    try {
      const [projects, providers] = await Promise.all([
        this.api.listProjects(),
        this.api.listProviders().catch(() => [] as ProviderCatalogEntry[]),
      ]);
      this.projects.set(projects);
      this.providers.set(providers);

      const currentId = this.activeProjectId();
      const targetId =
        currentId && projects.some((p) => p.id === currentId)
          ? currentId
          : (projects[0]?.id ?? null);

      this.activeProjectId.set(targetId);
      if (targetId) {
        await this.refreshActiveProjectData();
      }
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  async selectProject(projectId: string): Promise<void> {
    if (projectId === this.activeProjectId()) {
      return;
    }
    this.activeProjectId.set(projectId);
    this.selectedTrace.set(null);
    this.selectedEvaluationRun.set(null);
    this.selectedExperiment.set(null);
    this.regressionComparison.set(null);
    this.newlyCreatedKey.set(null);
    this.traceFilters.update((prev) => ({ ...prev, agentId: '', offset: 0 }));
    await this.refreshActiveProjectData();
  }

  async refreshActiveProjectData(): Promise<void> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    const filters = this.traceFilters();
    try {
      const [metrics, traces, agents, apiKeys, datasets, evaluationRuns, experiments] =
        await Promise.all([
          this.api.getMetricsOverview(projectId, filters.agentId || undefined),
          this.api.listTraces(projectId, {
            status: filters.status || undefined,
            agentId: filters.agentId || undefined,
            limit: filters.limit,
            offset: filters.offset,
          }),
          this.api.listAgents(projectId),
          this.api.listApiKeys(projectId),
          this.api.listDatasets(projectId),
          this.api.listEvaluationRuns(projectId),
          this.api.listExperiments(projectId),
        ]);

      this.metrics.set(metrics);
      this.tracesPage.set(traces);
      this.agents.set(agents);
      this.apiKeys.set(apiKeys);
      this.datasets.set(datasets);
      this.evaluationRuns.set(evaluationRuns);
      this.experiments.set(experiments);
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  async updateTraceFilters(patch: Partial<TraceFiltersState>): Promise<void> {
    const prev = this.traceFilters();
    const shouldRefetch =
      patch.status !== undefined ||
      patch.agentId !== undefined ||
      patch.limit !== undefined ||
      patch.offset !== undefined;

    this.traceFilters.set({
      ...prev,
      ...patch,
      offset: patch.offset !== undefined ? patch.offset : shouldRefetch ? 0 : prev.offset,
    });

    if (shouldRefetch) {
      await this.refreshActiveProjectData();
    }
  }

  async loadTraceDetail(traceId: string): Promise<void> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return;
    }

    this.loadingTraceDetail.set(true);
    this.replayResult.set(null);
    this.errorMessage.set(null);
    try {
      const detail = await this.api.getTraceDetail(projectId, traceId);
      this.selectedTrace.set(detail);
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
    } finally {
      this.loadingTraceDetail.set(false);
    }
  }

  async createProject(input: CreateProjectInput): Promise<Project | null> {
    this.errorMessage.set(null);
    try {
      const project = await this.api.createProject(input);
      this.projects.update((list) => [project, ...list]);
      this.activeProjectId.set(project.id);
      this.selectedTrace.set(null);
      this.newlyCreatedKey.set(null);
      await this.refreshActiveProjectData();
      return project;
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
      return null;
    }
  }

  async createApiKey(name: string): Promise<CreatedApiKey | null> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return null;
    }
    this.errorMessage.set(null);
    try {
      const created = await this.api.createApiKey(projectId, { name });
      this.newlyCreatedKey.set(created);
      const keys = await this.api.listApiKeys(projectId);
      this.apiKeys.set(keys);
      return created;
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
      return null;
    }
  }

  async revokeApiKey(keyId: string): Promise<void> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.revokeApiKey(projectId, keyId);
      const keys = await this.api.listApiKeys(projectId);
      this.apiKeys.set(keys);
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
    }
  }

  async registerAgent(
    input: Partial<RegisterAgentInput> & { name: string }
  ): Promise<Agent | null> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return null;
    }
    this.errorMessage.set(null);
    try {
      const agent = await this.api.registerAgent(projectId, input);
      const agents = await this.api.listAgents(projectId);
      this.agents.set(agents);
      return agent;
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
      return null;
    }
  }

  async createDataset(input: CreateDatasetInput): Promise<Dataset | null> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return null;
    }
    this.errorMessage.set(null);
    try {
      const created = await this.api.createDataset(projectId, input);
      const datasets = await this.api.listDatasets(projectId);
      this.datasets.set(datasets);
      return created;
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
      return null;
    }
  }

  async importJsonlItems(datasetId: string, jsonl: string): Promise<number> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return 0;
    }
    this.errorMessage.set(null);
    try {
      const added = await this.api.importDatasetItems(projectId, datasetId, { jsonl });
      const datasets = await this.api.listDatasets(projectId);
      this.datasets.set(datasets);
      return added.length;
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
      return 0;
    }
  }

  async loadEvaluationRunDetail(runId: string): Promise<void> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return;
    }
    this.errorMessage.set(null);
    try {
      const detail = await this.api.getEvaluationRunDetail(projectId, runId);
      this.selectedEvaluationRun.set(detail);
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
    }
  }

  async markEvaluationBaseline(runId: string): Promise<void> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return;
    }
    this.errorMessage.set(null);
    try {
      await this.api.markBaseline(projectId, runId);
      const runs = await this.api.listEvaluationRuns(projectId);
      this.evaluationRuns.set(runs);
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
    }
  }

  async compareEvaluationRuns(baselineRunId: string, candidateRunId: string): Promise<void> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return;
    }
    this.errorMessage.set(null);
    try {
      const comparison = await this.api.compareRuns(projectId, baselineRunId, candidateRunId);
      this.regressionComparison.set(comparison);
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
    }
  }

  async loadExperimentDetail(experimentId: string): Promise<void> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return;
    }
    this.errorMessage.set(null);
    try {
      const detail = await this.api.getExperimentDetail(projectId, experimentId);
      this.selectedExperiment.set(detail);
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
    }
  }

  async runExperiment(input: CreateExperimentInput): Promise<ExperimentDetail | null> {
    const projectId = this.activeProjectId();
    if (!projectId) {
      return null;
    }
    this.errorMessage.set(null);
    try {
      const detail = await this.api.runExperiment(projectId, input);
      this.selectedExperiment.set(detail);
      const [experiments, evaluationRuns] = await Promise.all([
        this.api.listExperiments(projectId),
        this.api.listEvaluationRuns(projectId),
      ]);
      this.experiments.set(experiments);
      this.evaluationRuns.set(evaluationRuns);
      return detail;
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
      return null;
    }
  }

  async replaySelectedTrace(input: ReplayTraceInput): Promise<TraceReplayResult | null> {
    const projectId = this.activeProjectId();
    const trace = this.selectedTrace();
    if (!projectId || !trace) {
      return null;
    }

    this.replayingTrace.set(true);
    this.errorMessage.set(null);
    try {
      const result = await this.api.replayTrace(projectId, trace.id, input);
      this.replayResult.set(result);
      return result;
    } catch (err) {
      this.errorMessage.set(extractErrorMessage(err));
      return null;
    } finally {
      this.replayingTrace.set(false);
    }
  }
}

function extractErrorMessage(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const httpErr = err as {
      error?: { error?: { message?: string }; message?: string };
      message?: string;
    };
    if (httpErr.error?.error?.message) {
      return httpErr.error.error.message;
    }
    if (httpErr.error?.message) {
      return httpErr.error.message;
    }
    if (httpErr.message) {
      return httpErr.message;
    }
  }
  return 'Unexpected API error';
}
