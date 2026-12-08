import type {
  Agent,
  ApiKeySummary,
  CaptureMode,
  CreateDatasetInput,
  CreateProjectInput,
  Dataset,
  DatasetItem,
  DatasetItemInput,
  EvaluationRunDetail,
  EvaluationRunStatus,
  EvaluationRunSummary,
  EvaluatorConfig,
  ExperimentDetail,
  ExperimentHighlights,
  ExperimentStatus,
  ExperimentSummary,
  ExperimentVariantConfig,
  JsonObject,
  JsonValue,
  ListTracesQuery,
  ListTracesResponse,
  LlmCompletionRequest,
  LlmCompletionResponse,
  MetricsOverview,
  MetricsOverviewQuery,
  Project,
  ProviderCatalogEntry,
  ProviderKind,
  RegisterAgentInput,
  SideEffectHint,
  SpanError,
  SpanKind,
  SpanStatus,
  TraceDetail,
} from '@evalloom/contracts';

export interface StoredApiKey extends ApiKeySummary {
  keyHash: string;
}

export interface ProjectRepository {
  create(input: CreateProjectInput): Promise<Project>;
  findById(id: string): Promise<Project | null>;
  findBySlug(slug: string): Promise<Project | null>;
  list(): Promise<Project[]>;
  updateCaptureMode(id: string, captureMode: CaptureMode): Promise<Project | null>;
}

export interface ApiKeyRepository {
  create(params: {
    projectId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
  }): Promise<ApiKeySummary>;
  findActiveByHash(keyHash: string): Promise<StoredApiKey | null>;
  listByProject(projectId: string): Promise<ApiKeySummary[]>;
  revoke(projectId: string, keyId: string): Promise<boolean>;
  touchLastUsed(keyId: string, usedAt: Date): Promise<void>;
}

export interface AgentRepository {
  upsert(projectId: string, input: RegisterAgentInput): Promise<Agent>;
  findById(projectId: string, agentId: string): Promise<Agent | null>;
  findByNameAndVersion(
    projectId: string,
    name: string,
    version: string
  ): Promise<Agent | null>;
  listByProject(projectId: string): Promise<Agent[]>;
}

export interface NormalizedSpanForStorage {
  projectId: string;
  agentId: string | null;
  externalTraceId: string;
  externalSpanId: string;
  parentSpanId: string | null;
  name: string;
  kind: SpanKind;
  status: SpanStatus;
  provider: string | null;
  model: string | null;
  startedAt: Date;
  endedAt: Date;
  durationMs: number;
  retryCount: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  estimatedCostUsd: number;
  pricingVersion: string | null;
  sideEffectHint: SideEffectHint | null;
  attributes: JsonObject;
  inputPayload: JsonValue | null;
  outputPayload: JsonValue | null;
  errorDetails: SpanError | null;
  traceMetadata: JsonObject;
}

export interface TelemetryRepository {
  ingestSpans(spans: ReadonlyArray<NormalizedSpanForStorage>): Promise<number>;
  listTraces(projectId: string, query: ListTracesQuery): Promise<ListTracesResponse>;
  getTraceDetail(projectId: string, traceId: string): Promise<TraceDetail | null>;
  getMetricsOverview(
    projectId: string,
    query: MetricsOverviewQuery
  ): Promise<MetricsOverview>;
}

export interface NewEvaluationResultRecord {
  datasetItemId: string;
  traceId: string | null;
  evaluatorName: string;
  evaluatorType: string;
  evaluatorVersion: string;
  passed: boolean;
  score: number;
  reason: string;
  durationMs: number;
  estimatedCostUsd: number;
  details: JsonObject;
}

export interface CreateEvaluationRunStorageParams {
  projectId: string;
  datasetId: string;
  name: string;
  status: EvaluationRunStatus;
  agentName: string | null;
  agentVersion: string | null;
  provider: string | null;
  model: string | null;
  promptVersion: string | null;
  isBaseline: boolean;
  totalItems: number;
  totalEvaluations: number;
  passedEvaluations: number;
  passRate: number;
  avgScore: number;
  avgDurationMs: number;
  totalEstimatedCostUsd: number;
  evaluators: EvaluatorConfig[];
  metadata: JsonObject;
  results: ReadonlyArray<NewEvaluationResultRecord>;
}

export interface EvaluationRepository {
  createDataset(projectId: string, input: CreateDatasetInput): Promise<Dataset>;
  findDatasetById(projectId: string, datasetId: string): Promise<Dataset | null>;
  findDatasetByNameAndVersion(
    projectId: string,
    name: string,
    version: string
  ): Promise<Dataset | null>;
  listDatasets(projectId: string): Promise<Dataset[]>;
  addDatasetItems(
    projectId: string,
    datasetId: string,
    items: ReadonlyArray<DatasetItemInput>
  ): Promise<DatasetItem[]>;
  listDatasetItems(projectId: string, datasetId: string): Promise<DatasetItem[]>;
  createRunWithResults(params: CreateEvaluationRunStorageParams): Promise<EvaluationRunDetail>;
  listRuns(projectId: string, datasetId?: string): Promise<EvaluationRunSummary[]>;
  getRunDetail(projectId: string, runId: string): Promise<EvaluationRunDetail | null>;
  setBaseline(projectId: string, runId: string): Promise<EvaluationRunSummary | null>;
}

export interface LlmExecutionPort {
  complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse>;
  getCatalog(): ProviderCatalogEntry[];
}

export interface NewExperimentVariantStorageRecord {
  variantName: string;
  provider: ProviderKind;
  model: string;
  evaluationRunId: string | null;
  passRate: number;
  avgScore: number;
  avgDurationMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostUsd: number;
  errorCount: number;
  config: ExperimentVariantConfig;
}

export interface CreateExperimentStorageParams {
  projectId: string;
  datasetId: string;
  name: string;
  description: string | null;
  status: ExperimentStatus;
  highlights: ExperimentHighlights;
  metadata: JsonObject;
  variants: ReadonlyArray<NewExperimentVariantStorageRecord>;
}

export interface ExperimentRepository {
  createExperimentWithVariants(params: CreateExperimentStorageParams): Promise<ExperimentDetail>;
  listExperiments(projectId: string): Promise<ExperimentSummary[]>;
  getExperimentDetail(projectId: string, experimentId: string): Promise<ExperimentDetail | null>;
}
