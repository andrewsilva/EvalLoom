import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  Agent,
  ApiKeySummary,
  CreateApiKeyInput,
  CreateDatasetInput,
  CreateExperimentInput,
  CreateProjectInput,
  CreatedApiKey,
  Dataset,
  DatasetItem,
  EvaluationRunDetail,
  EvaluationRunSummary,
  ExperimentDetail,
  ExperimentSummary,
  ImportDatasetItemsInput,
  ListTracesResponse,
  MetricsOverview,
  Project,
  ProviderCatalogEntry,
  RegisterAgentInput,
  RegressionComparison,
  ReplayTraceInput,
  SpanTreeNode,
  TraceDetail,
  TraceReplayResult,
  TraceStatus,
} from '@evalloom/contracts';
import { firstValueFrom } from 'rxjs';

export interface TraceDetailWithTree extends TraceDetail {
  spanTree: SpanTreeNode[];
}

export interface HealthStatus {
  status: 'ok';
  service: string;
  version: string;
  timestamp: string;
}

export interface TraceFilterParams {
  agentId?: string;
  status?: TraceStatus;
  limit?: number;
  offset?: number;
}

declare global {
  interface Window {
    __EVALLOOM_API_BASE__?: string;
  }
}

@Injectable({ providedIn: 'root' })
export class ApiClientService {
  private readonly http = inject(HttpClient);

  private get baseUrl(): string {
    if (typeof window !== 'undefined' && typeof window.__EVALLOOM_API_BASE__ === 'string') {
      return window.__EVALLOOM_API_BASE__.replace(/\/+$/, '');
    }
    return '';
  }

  getHealth(): Promise<HealthStatus> {
    return firstValueFrom(this.http.get<HealthStatus>(`${this.baseUrl}/health`));
  }

  async listProjects(): Promise<Project[]> {
    const res = await firstValueFrom(
      this.http.get<{ items: Project[] }>(`${this.baseUrl}/v1/projects`)
    );
    return res.items;
  }

  createProject(input: CreateProjectInput): Promise<Project> {
    return firstValueFrom(this.http.post<Project>(`${this.baseUrl}/v1/projects`, input));
  }

  async listApiKeys(projectId: string): Promise<ApiKeySummary[]> {
    const res = await firstValueFrom(
      this.http.get<{ items: ApiKeySummary[] }>(`${this.baseUrl}/v1/projects/${projectId}/api-keys`)
    );
    return res.items;
  }

  createApiKey(projectId: string, input: CreateApiKeyInput): Promise<CreatedApiKey> {
    return firstValueFrom(
      this.http.post<CreatedApiKey>(`${this.baseUrl}/v1/projects/${projectId}/api-keys`, input)
    );
  }

  async revokeApiKey(projectId: string, keyId: string): Promise<void> {
    await firstValueFrom(
      this.http.delete<void>(`${this.baseUrl}/v1/projects/${projectId}/api-keys/${keyId}`)
    );
  }

  async listAgents(projectId: string): Promise<Agent[]> {
    const res = await firstValueFrom(
      this.http.get<{ items: Agent[] }>(`${this.baseUrl}/v1/projects/${projectId}/agents`)
    );
    return res.items;
  }

  registerAgent(
    projectId: string,
    input: Partial<RegisterAgentInput> & { name: string }
  ): Promise<Agent> {
    return firstValueFrom(
      this.http.post<Agent>(`${this.baseUrl}/v1/projects/${projectId}/agents`, input)
    );
  }

  listTraces(projectId: string, filters: TraceFilterParams = {}): Promise<ListTracesResponse> {
    let params = new HttpParams();
    if (filters.agentId) {
      params = params.set('agentId', filters.agentId);
    }
    if (filters.status) {
      params = params.set('status', filters.status);
    }
    if (filters.limit !== undefined) {
      params = params.set('limit', String(filters.limit));
    }
    if (filters.offset !== undefined) {
      params = params.set('offset', String(filters.offset));
    }

    return firstValueFrom(
      this.http.get<ListTracesResponse>(`${this.baseUrl}/v1/projects/${projectId}/traces`, {
        params,
      })
    );
  }

  getTraceDetail(projectId: string, traceId: string): Promise<TraceDetailWithTree> {
    return firstValueFrom(
      this.http.get<TraceDetailWithTree>(
        `${this.baseUrl}/v1/projects/${projectId}/traces/${traceId}`
      )
    );
  }

  getMetricsOverview(projectId: string, agentId?: string): Promise<MetricsOverview> {
    let params = new HttpParams();
    if (agentId) {
      params = params.set('agentId', agentId);
    }

    return firstValueFrom(
      this.http.get<MetricsOverview>(`${this.baseUrl}/v1/projects/${projectId}/metrics/overview`, {
        params,
      })
    );
  }

  async listDatasets(projectId: string): Promise<Dataset[]> {
    const res = await firstValueFrom(
      this.http.get<{ items: Dataset[] }>(`${this.baseUrl}/v1/projects/${projectId}/datasets`)
    );
    return res.items;
  }

  createDataset(projectId: string, input: CreateDatasetInput): Promise<Dataset> {
    return firstValueFrom(
      this.http.post<Dataset>(`${this.baseUrl}/v1/projects/${projectId}/datasets`, input)
    );
  }

  async importDatasetItems(
    projectId: string,
    datasetId: string,
    input: ImportDatasetItemsInput
  ): Promise<DatasetItem[]> {
    const res = await firstValueFrom(
      this.http.post<{ items: DatasetItem[] }>(
        `${this.baseUrl}/v1/projects/${projectId}/datasets/${datasetId}/items/import`,
        input
      )
    );
    return res.items;
  }

  async listEvaluationRuns(projectId: string, datasetId?: string): Promise<EvaluationRunSummary[]> {
    let params = new HttpParams();
    if (datasetId) {
      params = params.set('datasetId', datasetId);
    }
    const res = await firstValueFrom(
      this.http.get<{ items: EvaluationRunSummary[] }>(
        `${this.baseUrl}/v1/projects/${projectId}/evaluations/runs`,
        { params }
      )
    );
    return res.items;
  }

  getEvaluationRunDetail(projectId: string, runId: string): Promise<EvaluationRunDetail> {
    return firstValueFrom(
      this.http.get<EvaluationRunDetail>(
        `${this.baseUrl}/v1/projects/${projectId}/evaluations/runs/${runId}`
      )
    );
  }

  markBaseline(projectId: string, runId: string): Promise<EvaluationRunSummary> {
    return firstValueFrom(
      this.http.post<EvaluationRunSummary>(
        `${this.baseUrl}/v1/projects/${projectId}/evaluations/runs/${runId}/baseline`,
        {}
      )
    );
  }

  compareRuns(
    projectId: string,
    baselineRunId: string,
    candidateRunId: string
  ): Promise<RegressionComparison> {
    const params = new HttpParams()
      .set('baselineRunId', baselineRunId)
      .set('candidateRunId', candidateRunId);

    return firstValueFrom(
      this.http.get<RegressionComparison>(
        `${this.baseUrl}/v1/projects/${projectId}/evaluations/compare`,
        { params }
      )
    );
  }

  async listProviders(): Promise<ProviderCatalogEntry[]> {
    const res = await firstValueFrom(
      this.http.get<{ items: ProviderCatalogEntry[] }>(`${this.baseUrl}/v1/providers`)
    );
    return res.items;
  }

  async listExperiments(projectId: string): Promise<ExperimentSummary[]> {
    const res = await firstValueFrom(
      this.http.get<{ items: ExperimentSummary[] }>(
        `${this.baseUrl}/v1/projects/${projectId}/experiments`
      )
    );
    return res.items;
  }

  getExperimentDetail(projectId: string, experimentId: string): Promise<ExperimentDetail> {
    return firstValueFrom(
      this.http.get<ExperimentDetail>(
        `${this.baseUrl}/v1/projects/${projectId}/experiments/${experimentId}`
      )
    );
  }

  runExperiment(projectId: string, input: CreateExperimentInput): Promise<ExperimentDetail> {
    return firstValueFrom(
      this.http.post<ExperimentDetail>(
        `${this.baseUrl}/v1/projects/${projectId}/experiments`,
        input
      )
    );
  }

  replayTrace(
    projectId: string,
    traceId: string,
    input: ReplayTraceInput
  ): Promise<TraceReplayResult> {
    return firstValueFrom(
      this.http.post<TraceReplayResult>(
        `${this.baseUrl}/v1/projects/${projectId}/traces/${traceId}/replay`,
        input
      )
    );
  }
}
