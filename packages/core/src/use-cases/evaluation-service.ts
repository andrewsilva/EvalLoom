import type {
  CompareRunsQuery,
  CreateDatasetInput,
  CreateEvaluationRunInput,
  Dataset,
  DatasetItem,
  DatasetItemInput,
  EvaluationRunDetail,
  EvaluationRunSummary,
  ImportDatasetItemsInput,
  PromoteTracesToDatasetInput,
  RegressionComparison,
} from '@evalloom/contracts';
import {
  compareEvaluationRuns,
  evaluateObservation,
  evaluateWithLlmJudge,
  parseDatasetJsonl,
} from '@evalloom/evaluations';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import type {
  EvaluationRepository,
  LlmExecutionPort,
  NewEvaluationResultRecord,
  ProjectRepository,
  TelemetryRepository,
} from '../ports/repositories.js';

export interface EvaluationServiceDeps {
  projects: ProjectRepository;
  telemetry: TelemetryRepository;
  evaluations: EvaluationRepository;
  llm?: LlmExecutionPort;
}

export class EvaluationService {
  constructor(private readonly deps: EvaluationServiceDeps) {}

  async createDataset(projectId: string, input: CreateDatasetInput): Promise<Dataset> {
    await this.assertProjectExists(projectId);

    const existing = await this.deps.evaluations.findDatasetByNameAndVersion(
      projectId,
      input.name,
      input.version
    );
    if (existing) {
      throw new ConflictError(
        `Dataset "${input.name}" version "${input.version}" already exists in this project`
      );
    }

    return this.deps.evaluations.createDataset(projectId, input);
  }

  async listDatasets(projectId: string): Promise<Dataset[]> {
    await this.assertProjectExists(projectId);
    return this.deps.evaluations.listDatasets(projectId);
  }

  async getDatasetOrThrow(projectId: string, datasetId: string): Promise<Dataset> {
    const dataset = await this.deps.evaluations.findDatasetById(projectId, datasetId);
    if (!dataset) {
      throw new NotFoundError(`Dataset "${datasetId}" not found`);
    }
    return dataset;
  }

  async listDatasetItems(projectId: string, datasetId: string): Promise<DatasetItem[]> {
    await this.getDatasetOrThrow(projectId, datasetId);
    return this.deps.evaluations.listDatasetItems(projectId, datasetId);
  }

  async importDatasetItems(
    projectId: string,
    datasetId: string,
    input: ImportDatasetItemsInput
  ): Promise<DatasetItem[]> {
    await this.getDatasetOrThrow(projectId, datasetId);

    const itemsToInsert: DatasetItemInput[] = [];
    if (input.items) {
      itemsToInsert.push(...input.items);
    }
    if (input.jsonl) {
      try {
        itemsToInsert.push(...parseDatasetJsonl(input.jsonl));
      } catch (err) {
        throw new ValidationError(err instanceof Error ? err.message : 'Invalid JSONL payload');
      }
    }

    if (itemsToInsert.length === 0) {
      throw new ValidationError('No dataset items provided to import');
    }

    return this.deps.evaluations.addDatasetItems(projectId, datasetId, itemsToInsert);
  }

  async promoteTracesToDataset(
    projectId: string,
    datasetId: string,
    input: PromoteTracesToDatasetInput
  ): Promise<DatasetItem[]> {
    await this.getDatasetOrThrow(projectId, datasetId);

    const promoted: DatasetItemInput[] = [];

    for (const traceId of input.traceIds) {
      const detail = await this.deps.telemetry.getTraceDetail(projectId, traceId);
      if (!detail) {
        throw new NotFoundError(`Trace "${traceId}" not found in project`);
      }

      const rootSpan = detail.spans.find((s) => s.parentSpanId === null) ?? detail.spans[0];
      const toolCalls = detail.spans.filter((s) => s.kind === 'tool').map((s) => s.name);

      promoted.push({
        input: rootSpan?.inputPayload ?? { traceName: detail.name, metadata: detail.metadata },
        expectedOutput: rootSpan?.outputPayload ?? undefined,
        expectedToolCalls: toolCalls,
        scenario: input.scenario ?? detail.name,
        tags: detail.status === 'error' ? ['regression', 'captured-error'] : ['captured-trace'],
        metadata: {
          externalTraceId: detail.externalTraceId,
          capturedDurationMs: detail.durationMs,
          capturedCostUsd: detail.estimatedCostUsd,
        },
        sourceTraceId: detail.id,
      });
    }

    return this.deps.evaluations.addDatasetItems(projectId, datasetId, promoted);
  }

  async runEvaluation(
    projectId: string,
    input: CreateEvaluationRunInput
  ): Promise<EvaluationRunDetail> {
    await this.getDatasetOrThrow(projectId, input.datasetId);

    const datasetItems = await this.deps.evaluations.listDatasetItems(projectId, input.datasetId);
    const itemsById = new Map<string, DatasetItem>(datasetItems.map((item) => [item.id, item]));

    const results: NewEvaluationResultRecord[] = [];
    let totalDurationMs = 0;
    let totalCostUsd = 0;

    for (const observation of input.observations) {
      const item = itemsById.get(observation.datasetItemId);
      if (!item) {
        throw new ValidationError(
          `Observation references unknown datasetItemId "${observation.datasetItemId}"`
        );
      }

      totalDurationMs += observation.durationMs;
      totalCostUsd += observation.estimatedCostUsd;

      for (const evaluator of input.evaluators) {
        const outcome =
          evaluator.type === 'llm_judge'
            ? this.deps.llm
              ? await evaluateWithLlmJudge(evaluator, item, observation, this.deps.llm)
              : {
                  evaluatorName: evaluator.name ?? `llm_judge:${evaluator.model}`,
                  evaluatorType: 'llm_judge' as const,
                  evaluatorVersion: '2026.12.0',
                  passed: false,
                  score: 0,
                  reason: 'No LLM provider port configured for llm_judge evaluator',
                  details: {},
                }
            : evaluateObservation(evaluator, item, observation);
        results.push({
          datasetItemId: item.id,
          traceId: observation.traceId ?? null,
          evaluatorName: outcome.evaluatorName,
          evaluatorType: outcome.evaluatorType,
          evaluatorVersion: outcome.evaluatorVersion,
          passed: outcome.passed,
          score: outcome.score,
          reason: outcome.reason,
          durationMs: observation.durationMs,
          estimatedCostUsd: observation.estimatedCostUsd,
          details: outcome.details,
        });
      }
    }

    const totalItems = input.observations.length;
    const totalEvaluations = results.length;
    const passedEvaluations = results.filter((r) => r.passed).length;
    const passRate =
      totalEvaluations > 0 ? Number((passedEvaluations / totalEvaluations).toFixed(4)) : 0;
    const avgScore =
      totalEvaluations > 0
        ? Number((results.reduce((sum, r) => sum + r.score, 0) / totalEvaluations).toFixed(4))
        : 0;
    const avgDurationMs = totalItems > 0 ? Number((totalDurationMs / totalItems).toFixed(2)) : 0;

    return this.deps.evaluations.createRunWithResults({
      projectId,
      datasetId: input.datasetId,
      name: input.name,
      status: 'completed',
      agentName: input.agentName ?? null,
      agentVersion: input.agentVersion ?? null,
      provider: input.provider ?? null,
      model: input.model ?? null,
      promptVersion: input.promptVersion ?? null,
      isBaseline: input.markAsBaseline,
      totalItems,
      totalEvaluations,
      passedEvaluations,
      passRate,
      avgScore,
      avgDurationMs,
      totalEstimatedCostUsd: Number(totalCostUsd.toFixed(6)),
      evaluators: input.evaluators,
      metadata: input.metadata,
      results,
    });
  }

  async listRuns(projectId: string, datasetId?: string): Promise<EvaluationRunSummary[]> {
    await this.assertProjectExists(projectId);
    return this.deps.evaluations.listRuns(projectId, datasetId);
  }

  async getRunDetail(projectId: string, runId: string): Promise<EvaluationRunDetail> {
    await this.assertProjectExists(projectId);
    const detail = await this.deps.evaluations.getRunDetail(projectId, runId);
    if (!detail) {
      throw new NotFoundError(`Evaluation run "${runId}" not found`);
    }
    return detail;
  }

  async markBaseline(projectId: string, runId: string): Promise<EvaluationRunSummary> {
    await this.assertProjectExists(projectId);
    const updated = await this.deps.evaluations.setBaseline(projectId, runId);
    if (!updated) {
      throw new NotFoundError(`Evaluation run "${runId}" not found`);
    }
    return updated;
  }

  async compareRuns(projectId: string, query: CompareRunsQuery): Promise<RegressionComparison> {
    await this.assertProjectExists(projectId);
    const [baseline, candidate] = await Promise.all([
      this.deps.evaluations.getRunDetail(projectId, query.baselineRunId),
      this.deps.evaluations.getRunDetail(projectId, query.candidateRunId),
    ]);

    if (!baseline) {
      throw new NotFoundError(`Baseline run "${query.baselineRunId}" not found`);
    }
    if (!candidate) {
      throw new NotFoundError(`Candidate run "${query.candidateRunId}" not found`);
    }

    return compareEvaluationRuns(baseline, candidate, {
      maxPassRateDrop: query.maxPassRateDrop,
      maxLatencyIncreasePct: query.maxLatencyIncreasePct,
      maxCostIncreasePct: query.maxCostIncreasePct,
    });
  }

  private async assertProjectExists(projectId: string): Promise<void> {
    const project = await this.deps.projects.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project "${projectId}" not found`);
    }
  }
}
