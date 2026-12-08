import type {
  CreateDatasetInput,
  Dataset,
  DatasetItem,
  DatasetItemInput,
  EvaluationResult,
  EvaluationRunDetail,
  EvaluationRunSummary,
} from '@evalloom/contracts';
import type { CreateEvaluationRunStorageParams, EvaluationRepository } from '@evalloom/core';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { EvalLoomDatabase } from '../client.js';
import {
  datasetItemsTable,
  datasetsTable,
  evaluationResultsTable,
  evaluationRunsTable,
} from '../schema.js';

function mapDataset(row: typeof datasetsTable.$inferSelect, itemCount: number): Dataset {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description,
    version: row.version,
    tags: row.tags,
    metadata: row.metadata,
    itemCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapDatasetItem(row: typeof datasetItemsTable.$inferSelect): DatasetItem {
  return {
    id: row.id,
    datasetId: row.datasetId,
    projectId: row.projectId,
    input: row.input,
    expectedOutput: row.expectedOutput ?? null,
    expectedToolCalls: row.expectedToolCalls,
    context: row.context ?? null,
    scenario: row.scenario,
    tags: row.tags,
    metadata: row.metadata,
    sourceTraceId: row.sourceTraceId,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapRunSummary(
  row: typeof evaluationRunsTable.$inferSelect,
  datasetName: string
): EvaluationRunSummary {
  return {
    id: row.id,
    projectId: row.projectId,
    datasetId: row.datasetId,
    datasetName,
    name: row.name,
    status: row.status,
    agentName: row.agentName,
    agentVersion: row.agentVersion,
    provider: row.provider,
    model: row.model,
    promptVersion: row.promptVersion,
    isBaseline: row.isBaseline,
    totalItems: row.totalItems,
    totalEvaluations: row.totalEvaluations,
    passedEvaluations: row.passedEvaluations,
    passRate: row.passRate,
    avgScore: row.avgScore,
    avgDurationMs: row.avgDurationMs,
    totalEstimatedCostUsd: row.totalEstimatedCostUsd,
    evaluators: row.evaluators,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapResult(row: typeof evaluationResultsTable.$inferSelect): EvaluationResult {
  return {
    id: row.id,
    runId: row.runId,
    datasetItemId: row.datasetItemId,
    traceId: row.traceId,
    evaluatorName: row.evaluatorName,
    evaluatorType: row.evaluatorType,
    evaluatorVersion: row.evaluatorVersion,
    passed: row.passed,
    score: row.score,
    reason: row.reason,
    durationMs: row.durationMs,
    estimatedCostUsd: row.estimatedCostUsd,
    details: row.details,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PgEvaluationRepository implements EvaluationRepository {
  constructor(private readonly db: EvalLoomDatabase) {}

  async createDataset(projectId: string, input: CreateDatasetInput): Promise<Dataset> {
    const [inserted] = await this.db
      .insert(datasetsTable)
      .values({
        projectId,
        name: input.name,
        description: input.description ?? null,
        version: input.version,
        tags: input.tags,
        metadata: input.metadata,
      })
      .returning();

    if (!inserted) {
      throw new Error('Failed to create dataset');
    }

    return mapDataset(inserted, 0);
  }

  async findDatasetById(projectId: string, datasetId: string): Promise<Dataset | null> {
    const [row] = await this.db
      .select()
      .from(datasetsTable)
      .where(and(eq(datasetsTable.projectId, projectId), eq(datasetsTable.id, datasetId)))
      .limit(1);

    if (!row) {
      return null;
    }

    const [countRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(datasetItemsTable)
      .where(eq(datasetItemsTable.datasetId, datasetId));

    return mapDataset(row, countRow?.count ?? 0);
  }

  async findDatasetByNameAndVersion(
    projectId: string,
    name: string,
    version: string
  ): Promise<Dataset | null> {
    const [row] = await this.db
      .select()
      .from(datasetsTable)
      .where(
        and(
          eq(datasetsTable.projectId, projectId),
          eq(datasetsTable.name, name),
          eq(datasetsTable.version, version)
        )
      )
      .limit(1);

    if (!row) {
      return null;
    }

    const [countRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(datasetItemsTable)
      .where(eq(datasetItemsTable.datasetId, row.id));

    return mapDataset(row, countRow?.count ?? 0);
  }

  async listDatasets(projectId: string): Promise<Dataset[]> {
    const rows = await this.db
      .select()
      .from(datasetsTable)
      .where(eq(datasetsTable.projectId, projectId))
      .orderBy(desc(datasetsTable.createdAt));

    if (rows.length === 0) {
      return [];
    }

    const counts = await this.db
      .select({
        datasetId: datasetItemsTable.datasetId,
        count: sql<number>`count(*)::int`,
      })
      .from(datasetItemsTable)
      .where(eq(datasetItemsTable.projectId, projectId))
      .groupBy(datasetItemsTable.datasetId);

    const countMap = new Map(counts.map((c) => [c.datasetId, c.count]));
    return rows.map((row) => mapDataset(row, countMap.get(row.id) ?? 0));
  }

  async addDatasetItems(
    projectId: string,
    datasetId: string,
    items: ReadonlyArray<DatasetItemInput>
  ): Promise<DatasetItem[]> {
    if (items.length === 0) {
      return [];
    }

    const inserted = await this.db
      .insert(datasetItemsTable)
      .values(
        items.map((item) => ({
          projectId,
          datasetId,
          input: item.input,
          expectedOutput: item.expectedOutput ?? null,
          expectedToolCalls: item.expectedToolCalls,
          context: item.context ?? null,
          scenario: item.scenario ?? null,
          tags: item.tags,
          metadata: item.metadata,
          sourceTraceId: item.sourceTraceId ?? null,
        }))
      )
      .returning();

    await this.db
      .update(datasetsTable)
      .set({ updatedAt: new Date() })
      .where(eq(datasetsTable.id, datasetId));

    return inserted.map(mapDatasetItem);
  }

  async listDatasetItems(projectId: string, datasetId: string): Promise<DatasetItem[]> {
    const rows = await this.db
      .select()
      .from(datasetItemsTable)
      .where(
        and(eq(datasetItemsTable.projectId, projectId), eq(datasetItemsTable.datasetId, datasetId))
      )
      .orderBy(asc(datasetItemsTable.createdAt));

    return rows.map(mapDatasetItem);
  }

  async createRunWithResults(
    params: CreateEvaluationRunStorageParams
  ): Promise<EvaluationRunDetail> {
    return this.db.transaction(async (tx) => {
      if (params.isBaseline) {
        await tx
          .update(evaluationRunsTable)
          .set({ isBaseline: false })
          .where(
            and(
              eq(evaluationRunsTable.projectId, params.projectId),
              eq(evaluationRunsTable.datasetId, params.datasetId)
            )
          );
      }

      const [runRow] = await tx
        .insert(evaluationRunsTable)
        .values({
          projectId: params.projectId,
          datasetId: params.datasetId,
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
        })
        .returning();

      if (!runRow) {
        throw new Error('Failed to create evaluation run');
      }

      const insertedResults =
        params.results.length > 0
          ? await tx
              .insert(evaluationResultsTable)
              .values(
                params.results.map((r) => ({
                  runId: runRow.id,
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
                }))
              )
              .returning()
          : [];

      const [datasetRow] = await tx
        .select({ name: datasetsTable.name })
        .from(datasetsTable)
        .where(eq(datasetsTable.id, params.datasetId))
        .limit(1);

      return {
        ...mapRunSummary(runRow, datasetRow?.name ?? 'unknown'),
        results: insertedResults.map(mapResult),
      };
    });
  }

  async listRuns(projectId: string, datasetId?: string): Promise<EvaluationRunSummary[]> {
    const condition = datasetId
      ? and(
          eq(evaluationRunsTable.projectId, projectId),
          eq(evaluationRunsTable.datasetId, datasetId)
        )
      : eq(evaluationRunsTable.projectId, projectId);

    const rows = await this.db
      .select({
        run: evaluationRunsTable,
        datasetName: datasetsTable.name,
      })
      .from(evaluationRunsTable)
      .innerJoin(datasetsTable, eq(evaluationRunsTable.datasetId, datasetsTable.id))
      .where(condition)
      .orderBy(desc(evaluationRunsTable.createdAt));

    return rows.map((r) => mapRunSummary(r.run, r.datasetName));
  }

  async getRunDetail(projectId: string, runId: string): Promise<EvaluationRunDetail | null> {
    const [row] = await this.db
      .select({
        run: evaluationRunsTable,
        datasetName: datasetsTable.name,
      })
      .from(evaluationRunsTable)
      .innerJoin(datasetsTable, eq(evaluationRunsTable.datasetId, datasetsTable.id))
      .where(and(eq(evaluationRunsTable.projectId, projectId), eq(evaluationRunsTable.id, runId)))
      .limit(1);

    if (!row) {
      return null;
    }

    const resultRows = await this.db
      .select()
      .from(evaluationResultsTable)
      .where(eq(evaluationResultsTable.runId, runId))
      .orderBy(asc(evaluationResultsTable.createdAt));

    return {
      ...mapRunSummary(row.run, row.datasetName),
      results: resultRows.map(mapResult),
    };
  }

  async setBaseline(projectId: string, runId: string): Promise<EvaluationRunSummary | null> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(evaluationRunsTable)
        .where(and(eq(evaluationRunsTable.projectId, projectId), eq(evaluationRunsTable.id, runId)))
        .limit(1);

      if (!existing) {
        return null;
      }

      await tx
        .update(evaluationRunsTable)
        .set({ isBaseline: false })
        .where(
          and(
            eq(evaluationRunsTable.projectId, projectId),
            eq(evaluationRunsTable.datasetId, existing.datasetId)
          )
        );

      const [updated] = await tx
        .update(evaluationRunsTable)
        .set({ isBaseline: true })
        .where(eq(evaluationRunsTable.id, runId))
        .returning();

      if (!updated) {
        return null;
      }

      const [datasetRow] = await tx
        .select({ name: datasetsTable.name })
        .from(datasetsTable)
        .where(eq(datasetsTable.id, updated.datasetId))
        .limit(1);

      return mapRunSummary(updated, datasetRow?.name ?? 'unknown');
    });
  }
}
