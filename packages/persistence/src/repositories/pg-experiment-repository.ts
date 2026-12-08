import type {
  ExperimentDetail,
  ExperimentSummary,
  ExperimentVariantResult,
} from '@evalloom/contracts';
import type { CreateExperimentStorageParams, ExperimentRepository } from '@evalloom/core';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { EvalLoomDatabase } from '../client.js';
import { datasetsTable, experimentsTable, experimentVariantsTable } from '../schema.js';

function mapVariant(row: typeof experimentVariantsTable.$inferSelect): ExperimentVariantResult {
  return {
    id: row.id,
    experimentId: row.experimentId,
    variantName: row.variantName,
    provider: row.provider,
    model: row.model,
    evaluationRunId: row.evaluationRunId,
    passRate: row.passRate,
    avgScore: row.avgScore,
    avgDurationMs: row.avgDurationMs,
    totalInputTokens: row.totalInputTokens,
    totalOutputTokens: row.totalOutputTokens,
    totalEstimatedCostUsd: row.totalEstimatedCostUsd,
    errorCount: row.errorCount,
    config: row.config,
  };
}

function mapSummary(
  row: typeof experimentsTable.$inferSelect,
  datasetName: string,
  variantCount: number
): ExperimentSummary {
  return {
    id: row.id,
    projectId: row.projectId,
    datasetId: row.datasetId,
    datasetName,
    name: row.name,
    description: row.description,
    status: row.status,
    variantCount,
    highlights: row.highlights,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PgExperimentRepository implements ExperimentRepository {
  constructor(private readonly db: EvalLoomDatabase) {}

  async createExperimentWithVariants(
    params: CreateExperimentStorageParams
  ): Promise<ExperimentDetail> {
    return this.db.transaction(async (tx) => {
      const [expRow] = await tx
        .insert(experimentsTable)
        .values({
          projectId: params.projectId,
          datasetId: params.datasetId,
          name: params.name,
          description: params.description,
          status: params.status,
          highlights: params.highlights,
          metadata: params.metadata,
        })
        .returning();

      if (!expRow) {
        throw new Error('Failed to create experiment');
      }

      const insertedVariants =
        params.variants.length > 0
          ? await tx
              .insert(experimentVariantsTable)
              .values(
                params.variants.map((v) => ({
                  experimentId: expRow.id,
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
        ...mapSummary(expRow, datasetRow?.name ?? 'unknown', insertedVariants.length),
        variants: insertedVariants.map(mapVariant),
      };
    });
  }

  async listExperiments(projectId: string): Promise<ExperimentSummary[]> {
    const rows = await this.db
      .select({
        experiment: experimentsTable,
        datasetName: datasetsTable.name,
      })
      .from(experimentsTable)
      .innerJoin(datasetsTable, eq(experimentsTable.datasetId, datasetsTable.id))
      .where(eq(experimentsTable.projectId, projectId))
      .orderBy(desc(experimentsTable.createdAt));

    if (rows.length === 0) {
      return [];
    }

    const counts = await this.db
      .select({
        experimentId: experimentVariantsTable.experimentId,
        count: sql<number>`count(*)::int`,
      })
      .from(experimentVariantsTable)
      .groupBy(experimentVariantsTable.experimentId);

    const countMap = new Map(counts.map((c) => [c.experimentId, c.count]));
    return rows.map((r) =>
      mapSummary(r.experiment, r.datasetName, countMap.get(r.experiment.id) ?? 0)
    );
  }

  async getExperimentDetail(
    projectId: string,
    experimentId: string
  ): Promise<ExperimentDetail | null> {
    const [row] = await this.db
      .select({
        experiment: experimentsTable,
        datasetName: datasetsTable.name,
      })
      .from(experimentsTable)
      .innerJoin(datasetsTable, eq(experimentsTable.datasetId, datasetsTable.id))
      .where(and(eq(experimentsTable.projectId, projectId), eq(experimentsTable.id, experimentId)))
      .limit(1);

    if (!row) {
      return null;
    }

    const variants = await this.db
      .select()
      .from(experimentVariantsTable)
      .where(eq(experimentVariantsTable.experimentId, experimentId))
      .orderBy(asc(experimentVariantsTable.createdAt));

    return {
      ...mapSummary(row.experiment, row.datasetName, variants.length),
      variants: variants.map(mapVariant),
    };
  }
}
