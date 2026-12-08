import crypto from 'node:crypto';
import type {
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
  Project,
} from '@evalloom/contracts';
import {
  EvaluationService,
  ExperimentService,
  type CreateEvaluationRunStorageParams,
  type CreateExperimentStorageParams,
  type EvaluationRepository,
  type ExperimentRepository,
  type ProjectRepository,
  type TelemetryRepository,
} from '@evalloom/core';
import { describe, expect, it } from 'vitest';
import { parseRedisConnection } from './connection.js';
import { createJobProcessor } from './processor.js';

function createMinimalInMemoryServices() {
  const projectsMap = new Map<string, Project>();
  const datasetsMap = new Map<string, Dataset>();
  const itemsByDataset = new Map<string, DatasetItem[]>();
  const runsMap = new Map<string, EvaluationRunDetail>();
  const experimentsMap = new Map<string, ExperimentDetail>();

  const projects: ProjectRepository = {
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
      projectsMap.set(project.id, project);
      return project;
    },
    async findById(id) {
      return projectsMap.get(id) ?? null;
    },
    async findBySlug(slug) {
      return [...projectsMap.values()].find((p) => p.slug === slug) ?? null;
    },
    async list() {
      return [...projectsMap.values()];
    },
    async updateCaptureMode() {
      return null;
    },
  };

  const telemetry: TelemetryRepository = {
    async ingestSpans() {
      return 0;
    },
    async listTraces() {
      return { items: [], total: 0, limit: 25, offset: 0 };
    },
    async getTraceDetail() {
      return null;
    },
    async getMetricsOverview() {
      throw new Error('not needed');
    },
  };

  const evaluationsRepo: EvaluationRepository = {
    async createDataset(projectId: string, input: CreateDatasetInput) {
      const now = new Date().toISOString();
      const ds: Dataset = {
        id: crypto.randomUUID(),
        projectId,
        name: input.name,
        description: input.description ?? null,
        version: input.version,
        tags: input.tags,
        metadata: input.metadata,
        itemCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      datasetsMap.set(ds.id, ds);
      itemsByDataset.set(ds.id, []);
      return ds;
    },
    async findDatasetById(projectId, datasetId) {
      const ds = datasetsMap.get(datasetId);
      if (!ds || ds.projectId !== projectId) return null;
      return { ...ds, itemCount: itemsByDataset.get(datasetId)?.length ?? 0 };
    },
    async findDatasetByNameAndVersion() {
      return null;
    },
    async listDatasets() {
      return [...datasetsMap.values()];
    },
    async addDatasetItems(projectId, datasetId, items: ReadonlyArray<DatasetItemInput>) {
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
      itemsByDataset.set(datasetId, [...(itemsByDataset.get(datasetId) ?? []), ...created]);
      return created;
    },
    async listDatasetItems(_projectId, datasetId) {
      return [...(itemsByDataset.get(datasetId) ?? [])];
    },
    async createRunWithResults(params: CreateEvaluationRunStorageParams) {
      const now = new Date().toISOString();
      const runId = crypto.randomUUID();
      const results: EvaluationResult[] = params.results.map((r) => ({
        id: crypto.randomUUID(),
        runId,
        ...r,
        createdAt: now,
      }));
      const detail: EvaluationRunDetail = {
        id: runId,
        projectId: params.projectId,
        datasetId: params.datasetId,
        datasetName: datasetsMap.get(params.datasetId)?.name ?? 'ds',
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
        results,
      };
      runsMap.set(runId, detail);
      return detail;
    },
    async listRuns(): Promise<EvaluationRunSummary[]> {
      return [...runsMap.values()];
    },
    async getRunDetail(_p, runId) {
      return runsMap.get(runId) ?? null;
    },
    async setBaseline() {
      return null;
    },
  };

  const experimentsRepo: ExperimentRepository = {
    async createExperimentWithVariants(params: CreateExperimentStorageParams) {
      const id = crypto.randomUUID();
      const variants: ExperimentVariantResult[] = params.variants.map((v) => ({
        id: crypto.randomUUID(),
        experimentId: id,
        ...v,
      }));
      const detail: ExperimentDetail = {
        id,
        projectId: params.projectId,
        datasetId: params.datasetId,
        datasetName: datasetsMap.get(params.datasetId)?.name ?? 'ds',
        name: params.name,
        description: params.description,
        status: params.status,
        variantCount: variants.length,
        highlights: params.highlights,
        metadata: params.metadata,
        createdAt: new Date().toISOString(),
        variants,
      };
      experimentsMap.set(id, detail);
      return detail;
    },
    async listExperiments(): Promise<ExperimentSummary[]> {
      return [...experimentsMap.values()];
    },
    async getExperimentDetail(_p, id) {
      return experimentsMap.get(id) ?? null;
    },
  };

  const evaluationService = new EvaluationService({
    projects,
    telemetry,
    evaluations: evaluationsRepo,
  });

  const experimentService = new ExperimentService({
    projects,
    evaluations: evaluationService,
    experiments: experimentsRepo,
    llm: {
      getCatalog: () => [],
      async complete(req) {
        return {
          provider: req.provider,
          model: req.model,
          content: JSON.stringify({ category: 'billing' }),
          toolCalls: [],
          usage: { inputTokens: 80, outputTokens: 20, cachedInputTokens: 0 },
          latencyMs: 120,
          finishReason: 'stop',
        };
      },
    },
  });

  return { projects, evaluationService, experimentService };
}

describe('@evalloom/worker — BullMQ Processor & Connection Suite', () => {
  it('parses standard and TLS Redis/Valkey URLs safely for BullMQ', () => {
    expect(parseRedisConnection('redis://127.0.0.1:6379')).toMatchObject({
      host: '127.0.0.1',
      port: 6379,
      maxRetriesPerRequest: null,
    });

    expect(parseRedisConnection('rediss://user:secret@valkey.internal:6380/2')).toMatchObject({
      host: 'valkey.internal',
      port: 6380,
      username: 'user',
      password: 'secret',
      db: 2,
      maxRetriesPerRequest: null,
    });
  });

  it('processes run_experiment and run_evaluation jobs and rejects malformed payloads', async () => {
    const { projects, evaluationService, experimentService } = createMinimalInMemoryServices();
    const processJob = createJobProcessor({ evaluationService, experimentService });

    const project = await projects.create({
      name: 'Worker Test',
      slug: 'worker-test',
      captureMode: 'redacted',
    });

    const dataset = await evaluationService.createDataset(project.id, {
      name: 'async-suite',
      version: '1.0.0',
      tags: [],
      metadata: {},
    });

    const items = await evaluationService.importDatasetItems(project.id, dataset.id, {
      items: [
        {
          input: { text: 'Invoice error' },
          expectedOutput: { category: 'billing' },
          expectedToolCalls: [],
          tags: [],
          metadata: {},
        },
      ],
    });

    const expResult = await processJob({
      type: 'run_experiment',
      projectId: project.id,
      input: {
        name: 'Async Local Benchmark',
        datasetId: dataset.id,
        evaluators: [{ type: 'exact_match', fieldPath: 'category' }],
        variants: [{ name: 'local-ollama', provider: 'ollama', model: 'llama3.2' }],
      },
    });
    expect(expResult.resultId).toBeTruthy();
    expect(expResult.summary).toContain('Async Local Benchmark');

    const evalResult = await processJob({
      type: 'run_evaluation',
      projectId: project.id,
      input: {
        datasetId: dataset.id,
        name: 'Async Eval Check',
        evaluators: [{ type: 'exact_match', fieldPath: 'category' }],
        observations: [
          {
            datasetItemId: items[0]!.id,
            actualOutput: { category: 'billing' },
            durationMs: 100,
            estimatedCostUsd: 0,
          },
        ],
      },
    });
    expect(evalResult.resultId).toBeTruthy();
    expect(evalResult.summary).toContain('100.0% pass rate');

    await expect(processJob({ type: 'unknown_job' })).rejects.toThrow();
  });
});
