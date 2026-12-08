import type {
  Agent,
  ApiKeySummary,
  CaptureMode,
  CreateProjectInput,
  JsonObject,
  JsonValue,
  ListTracesQuery,
  ListTracesResponse,
  MetricsOverview,
  MetricsOverviewQuery,
  Project,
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
