import type {
  AgentMetrics,
  ListTracesQuery,
  ListTracesResponse,
  MetricsOverview,
  MetricsOverviewQuery,
  ModelMetrics,
  SpanRecord,
  TraceDetail,
  TraceSummary,
} from '@evalloom/contracts';
import type { NormalizedSpanForStorage, TelemetryRepository } from '@evalloom/core';
import { and, asc, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import type { EvalLoomDatabase } from '../client.js';
import { agentsTable, spansTable, tracesTable } from '../schema.js';

function mapSpanRow(row: typeof spansTable.$inferSelect): SpanRecord {
  return {
    id: row.id,
    traceId: row.traceId,
    projectId: row.projectId,
    externalSpanId: row.externalSpanId,
    parentSpanId: row.parentSpanId ?? null,
    name: row.name,
    kind: row.kind,
    status: row.status,
    provider: row.provider ?? null,
    model: row.model ?? null,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt.toISOString(),
    durationMs: row.durationMs,
    retryCount: row.retryCount,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cachedInputTokens: row.cachedInputTokens,
    estimatedCostUsd: row.estimatedCostUsd,
    pricingVersion: row.pricingVersion ?? null,
    sideEffectHint: row.sideEffectHint ?? null,
    attributes: row.attributes,
    inputPayload: row.inputPayload ?? null,
    outputPayload: row.outputPayload ?? null,
    errorDetails: row.errorDetails ?? null,
  };
}

function roundUsd(amount: number): number {
  return Math.round(amount * 1_000_000) / 1_000_000;
}

export class PgTelemetryRepository implements TelemetryRepository {
  constructor(private readonly db: EvalLoomDatabase) {}

  async ingestSpans(spans: ReadonlyArray<NormalizedSpanForStorage>): Promise<number> {
    if (spans.length === 0) {
      return 0;
    }

    const groupedByTrace = new Map<string, NormalizedSpanForStorage[]>();
    for (const span of spans) {
      const groupKey = `${span.projectId}::${span.externalTraceId}`;
      const existing = groupedByTrace.get(groupKey);
      if (existing) {
        existing.push(span);
      } else {
        groupedByTrace.set(groupKey, [span]);
      }
    }

    await this.db.transaction(async (tx) => {
      for (const traceSpans of groupedByTrace.values()) {
        const firstSpan = traceSpans[0];
        if (!firstSpan) {
          continue;
        }

        const rootSpan = traceSpans.find((s) => s.parentSpanId === null) ?? firstSpan;
        const firstAgentId = traceSpans.find((s) => s.agentId !== null)?.agentId ?? null;
        const mergedMetadata = traceSpans.reduce<Record<string, NormalizedSpanForStorage['traceMetadata'][string]>>(
          (acc, span) => ({ ...acc, ...span.traceMetadata }),
          {}
        );

        const earliestStart = traceSpans.reduce(
          (min, span) => (span.startedAt < min ? span.startedAt : min),
          firstSpan.startedAt
        );
        const latestEnd = traceSpans.reduce(
          (max, span) => (span.endedAt > max ? span.endedAt : max),
          firstSpan.endedAt
        );

        const [traceRow] = await tx
          .insert(tracesTable)
          .values({
            projectId: firstSpan.projectId,
            agentId: firstAgentId,
            externalTraceId: firstSpan.externalTraceId,
            name: rootSpan.name,
            status: 'ok',
            startedAt: earliestStart,
            endedAt: latestEnd,
            durationMs: Math.max(0, latestEnd.getTime() - earliestStart.getTime()),
            metadata: mergedMetadata,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [tracesTable.projectId, tracesTable.externalTraceId],
            set: {
              agentId: sql`COALESCE(${tracesTable.agentId}, EXCLUDED.agent_id)`,
              metadata: sql`${tracesTable.metadata} || EXCLUDED.metadata`,
              updatedAt: new Date(),
            },
          })
          .returning({ id: tracesTable.id });

        if (!traceRow) {
          throw new Error(`Failed to upsert trace ${firstSpan.externalTraceId}`);
        }

        for (const span of traceSpans) {
          await tx
            .insert(spansTable)
            .values({
              traceId: traceRow.id,
              projectId: span.projectId,
              externalSpanId: span.externalSpanId,
              parentSpanId: span.parentSpanId,
              name: span.name,
              kind: span.kind,
              status: span.status,
              provider: span.provider,
              model: span.model,
              startedAt: span.startedAt,
              endedAt: span.endedAt,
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
            })
            .onConflictDoUpdate({
              target: [spansTable.traceId, spansTable.externalSpanId],
              set: {
                parentSpanId: span.parentSpanId,
                name: span.name,
                kind: span.kind,
                status: span.status,
                provider: span.provider,
                model: span.model,
                startedAt: span.startedAt,
                endedAt: span.endedAt,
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
              },
            });
        }

        // Recompute trace aggregates strictly from persisted spans for idempotency.
        const [agg] = await tx
          .select({
            minStart: sql<Date>`MIN(${spansTable.startedAt})`,
            maxEnd: sql<Date>`MAX(${spansTable.endedAt})`,
            sumInput: sql<number>`COALESCE(SUM(${spansTable.inputTokens}), 0)::int`,
            sumOutput: sql<number>`COALESCE(SUM(${spansTable.outputTokens}), 0)::int`,
            sumCached: sql<number>`COALESCE(SUM(${spansTable.cachedInputTokens}), 0)::int`,
            sumCost: sql<number>`COALESCE(SUM(${spansTable.estimatedCostUsd}), 0)::double precision`,
            spanCount: sql<number>`COUNT(*)::int`,
            errorCount: sql<number>`COUNT(*) FILTER (WHERE ${spansTable.status} = 'error')::int`,
            firstError: sql<string | null>`(
              SELECT (${spansTable.errorDetails}->>'message')
              FROM ${spansTable}
              WHERE ${spansTable.traceId} = ${traceRow.id} AND ${spansTable.status} = 'error'
              ORDER BY ${spansTable.startedAt} ASC
              LIMIT 1
            )`,
          })
          .from(spansTable)
          .where(eq(spansTable.traceId, traceRow.id));

        if (agg) {
          const minStart = agg.minStart ? new Date(agg.minStart) : earliestStart;
          const maxEnd = agg.maxEnd ? new Date(agg.maxEnd) : latestEnd;
          const durationMs = Math.max(0, maxEnd.getTime() - minStart.getTime());

          await tx
            .update(tracesTable)
            .set({
              startedAt: minStart,
              endedAt: maxEnd,
              durationMs,
              totalInputTokens: Number(agg.sumInput),
              totalOutputTokens: Number(agg.sumOutput),
              totalCachedInputTokens: Number(agg.sumCached),
              estimatedCostUsd: roundUsd(Number(agg.sumCost)),
              spanCount: Number(agg.spanCount),
              status: Number(agg.errorCount) > 0 ? 'error' : 'ok',
              errorMessage: agg.firstError ?? null,
              updatedAt: new Date(),
            })
            .where(eq(tracesTable.id, traceRow.id));
        }
      }
    });

    return spans.length;
  }

  async listTraces(projectId: string, query: ListTracesQuery): Promise<ListTracesResponse> {
    const conditions: SQL[] = [eq(tracesTable.projectId, projectId)];

    if (query.agentId) {
      conditions.push(eq(tracesTable.agentId, query.agentId));
    }
    if (query.status) {
      conditions.push(eq(tracesTable.status, query.status));
    }
    if (query.from) {
      conditions.push(gte(tracesTable.startedAt, new Date(query.from)));
    }
    if (query.to) {
      conditions.push(lte(tracesTable.startedAt, new Date(query.to)));
    }

    const whereClause = and(...conditions);

    const [countRow] = await this.db
      .select({ total: sql<number>`COUNT(*)::int` })
      .from(tracesTable)
      .where(whereClause);

    const rows = await this.db
      .select({
        trace: tracesTable,
        agentName: agentsTable.name,
      })
      .from(tracesTable)
      .leftJoin(agentsTable, eq(tracesTable.agentId, agentsTable.id))
      .where(whereClause)
      .orderBy(desc(tracesTable.startedAt))
      .limit(query.limit)
      .offset(query.offset);

    const items: TraceSummary[] = rows.map(({ trace, agentName }) => ({
      id: trace.id,
      projectId: trace.projectId,
      agentId: trace.agentId ?? null,
      agentName: agentName ?? null,
      externalTraceId: trace.externalTraceId,
      name: trace.name,
      status: trace.status,
      startedAt: trace.startedAt.toISOString(),
      endedAt: trace.endedAt ? trace.endedAt.toISOString() : null,
      durationMs: trace.durationMs,
      totalInputTokens: trace.totalInputTokens,
      totalOutputTokens: trace.totalOutputTokens,
      totalCachedInputTokens: trace.totalCachedInputTokens,
      estimatedCostUsd: roundUsd(trace.estimatedCostUsd),
      spanCount: trace.spanCount,
      errorMessage: trace.errorMessage ?? null,
      metadata: trace.metadata,
    }));

    return {
      items,
      total: Number(countRow?.total ?? 0),
      limit: query.limit,
      offset: query.offset,
    };
  }

  async getTraceDetail(projectId: string, traceId: string): Promise<TraceDetail | null> {
    const [row] = await this.db
      .select({
        trace: tracesTable,
        agentName: agentsTable.name,
      })
      .from(tracesTable)
      .leftJoin(agentsTable, eq(tracesTable.agentId, agentsTable.id))
      .where(and(eq(tracesTable.id, traceId), eq(tracesTable.projectId, projectId)))
      .limit(1);

    if (!row) {
      return null;
    }

    const spanRows = await this.db
      .select()
      .from(spansTable)
      .where(and(eq(spansTable.traceId, traceId), eq(spansTable.projectId, projectId)))
      .orderBy(asc(spansTable.startedAt), asc(spansTable.externalSpanId));

    return {
      id: row.trace.id,
      projectId: row.trace.projectId,
      agentId: row.trace.agentId ?? null,
      agentName: row.agentName ?? null,
      externalTraceId: row.trace.externalTraceId,
      name: row.trace.name,
      status: row.trace.status,
      startedAt: row.trace.startedAt.toISOString(),
      endedAt: row.trace.endedAt ? row.trace.endedAt.toISOString() : null,
      durationMs: row.trace.durationMs,
      totalInputTokens: row.trace.totalInputTokens,
      totalOutputTokens: row.trace.totalOutputTokens,
      totalCachedInputTokens: row.trace.totalCachedInputTokens,
      estimatedCostUsd: roundUsd(row.trace.estimatedCostUsd),
      spanCount: row.trace.spanCount,
      errorMessage: row.trace.errorMessage ?? null,
      metadata: row.trace.metadata,
      spans: spanRows.map(mapSpanRow),
    };
  }

  async getMetricsOverview(
    projectId: string,
    query: MetricsOverviewQuery
  ): Promise<MetricsOverview> {
    const traceConditions: SQL[] = [eq(tracesTable.projectId, projectId)];
    if (query.agentId) {
      traceConditions.push(eq(tracesTable.agentId, query.agentId));
    }
    if (query.from) {
      traceConditions.push(gte(tracesTable.startedAt, new Date(query.from)));
    }
    if (query.to) {
      traceConditions.push(lte(tracesTable.startedAt, new Date(query.to)));
    }
    const traceWhere = and(...traceConditions);

    const [traceAgg] = await this.db
      .select({
        totalTraces: sql<number>`COUNT(*)::int`,
        okTraces: sql<number>`COUNT(*) FILTER (WHERE ${tracesTable.status} = 'ok')::int`,
        errorTraces: sql<number>`COUNT(*) FILTER (WHERE ${tracesTable.status} = 'error')::int`,
        runningTraces: sql<number>`COUNT(*) FILTER (WHERE ${tracesTable.status} = 'running')::int`,
        avgDurationMs: sql<number>`COALESCE(AVG(${tracesTable.durationMs}), 0)::double precision`,
        p50DurationMs: sql<number>`COALESCE(percentile_cont(0.50) WITHIN GROUP (ORDER BY ${tracesTable.durationMs}), 0)::double precision`,
        p95DurationMs: sql<number>`COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY ${tracesTable.durationMs}), 0)::double precision`,
        p99DurationMs: sql<number>`COALESCE(percentile_cont(0.99) WITHIN GROUP (ORDER BY ${tracesTable.durationMs}), 0)::double precision`,
        totalInputTokens: sql<number>`COALESCE(SUM(${tracesTable.totalInputTokens}), 0)::int`,
        totalOutputTokens: sql<number>`COALESCE(SUM(${tracesTable.totalOutputTokens}), 0)::int`,
        totalCachedInputTokens: sql<number>`COALESCE(SUM(${tracesTable.totalCachedInputTokens}), 0)::int`,
        totalEstimatedCostUsd: sql<number>`COALESCE(SUM(${tracesTable.estimatedCostUsd}), 0)::double precision`,
      })
      .from(tracesTable)
      .where(traceWhere);

    const spanConditions: SQL[] = [eq(spansTable.projectId, projectId)];
    if (query.from) {
      spanConditions.push(gte(spansTable.startedAt, new Date(query.from)));
    }
    if (query.to) {
      spanConditions.push(lte(spansTable.startedAt, new Date(query.to)));
    }
    if (query.agentId) {
      spanConditions.push(eq(tracesTable.agentId, query.agentId));
    }

    const [toolAgg] = await this.db
      .select({
        total: sql<number>`COUNT(*)::int`,
        okCount: sql<number>`COUNT(*) FILTER (WHERE ${spansTable.status} = 'ok')::int`,
      })
      .from(spansTable)
      .innerJoin(tracesTable, eq(spansTable.traceId, tracesTable.id))
      .where(and(...spanConditions, eq(spansTable.kind, 'tool')));

    const modelRows = await this.db
      .select({
        provider: sql<string>`COALESCE(${spansTable.provider}, 'unknown')`,
        model: sql<string>`COALESCE(${spansTable.model}, 'unknown')`,
        spanCount: sql<number>`COUNT(*)::int`,
        errorCount: sql<number>`COUNT(*) FILTER (WHERE ${spansTable.status} = 'error')::int`,
        avgDurationMs: sql<number>`COALESCE(AVG(${spansTable.durationMs}), 0)::double precision`,
        inputTokens: sql<number>`COALESCE(SUM(${spansTable.inputTokens}), 0)::int`,
        outputTokens: sql<number>`COALESCE(SUM(${spansTable.outputTokens}), 0)::int`,
        estimatedCostUsd: sql<number>`COALESCE(SUM(${spansTable.estimatedCostUsd}), 0)::double precision`,
      })
      .from(spansTable)
      .innerJoin(tracesTable, eq(spansTable.traceId, tracesTable.id))
      .where(and(...spanConditions, sql`${spansTable.model} IS NOT NULL`))
      .groupBy(spansTable.provider, spansTable.model)
      .orderBy(desc(sql`COUNT(*)`));

    const agentRows = await this.db
      .select({
        agentId: tracesTable.agentId,
        agentName: sql<string>`COALESCE(${agentsTable.name}, 'unassigned')`,
        traceCount: sql<number>`COUNT(*)::int`,
        errorCount: sql<number>`COUNT(*) FILTER (WHERE ${tracesTable.status} = 'error')::int`,
        avgDurationMs: sql<number>`COALESCE(AVG(${tracesTable.durationMs}), 0)::double precision`,
        estimatedCostUsd: sql<number>`COALESCE(SUM(${tracesTable.estimatedCostUsd}), 0)::double precision`,
      })
      .from(tracesTable)
      .leftJoin(agentsTable, eq(tracesTable.agentId, agentsTable.id))
      .where(traceWhere)
      .groupBy(tracesTable.agentId, agentsTable.name)
      .orderBy(desc(sql`COUNT(*)`));

    const totalTraces = Number(traceAgg?.totalTraces ?? 0);
    const okTraces = Number(traceAgg?.okTraces ?? 0);
    const errorTraces = Number(traceAgg?.errorTraces ?? 0);
    const runningTraces = Number(traceAgg?.runningTraces ?? 0);
    const toolSpanCount = Number(toolAgg?.total ?? 0);
    const toolOkCount = Number(toolAgg?.okCount ?? 0);

    const byModel: ModelMetrics[] = modelRows.map((row) => ({
      provider: row.provider,
      model: row.model,
      spanCount: Number(row.spanCount),
      errorCount: Number(row.errorCount),
      avgDurationMs: Math.round(Number(row.avgDurationMs) * 100) / 100,
      inputTokens: Number(row.inputTokens),
      outputTokens: Number(row.outputTokens),
      estimatedCostUsd: roundUsd(Number(row.estimatedCostUsd)),
    }));

    const byAgent: AgentMetrics[] = agentRows.map((row) => {
      const count = Number(row.traceCount);
      const errors = Number(row.errorCount);
      return {
        agentId: row.agentId ?? null,
        agentName: row.agentName,
        traceCount: count,
        errorCount: errors,
        successRate: count > 0 ? Math.round(((count - errors) / count) * 10_000) / 10_000 : 0,
        avgDurationMs: Math.round(Number(row.avgDurationMs) * 100) / 100,
        estimatedCostUsd: roundUsd(Number(row.estimatedCostUsd)),
      };
    });

    return {
      totalTraces,
      okTraces,
      errorTraces,
      runningTraces,
      successRate: totalTraces > 0 ? Math.round((okTraces / totalTraces) * 10_000) / 10_000 : 0,
      errorRate: totalTraces > 0 ? Math.round((errorTraces / totalTraces) * 10_000) / 10_000 : 0,
      avgDurationMs: Math.round(Number(traceAgg?.avgDurationMs ?? 0) * 100) / 100,
      p50DurationMs: Math.round(Number(traceAgg?.p50DurationMs ?? 0) * 100) / 100,
      p95DurationMs: Math.round(Number(traceAgg?.p95DurationMs ?? 0) * 100) / 100,
      p99DurationMs: Math.round(Number(traceAgg?.p99DurationMs ?? 0) * 100) / 100,
      totalInputTokens: Number(traceAgg?.totalInputTokens ?? 0),
      totalOutputTokens: Number(traceAgg?.totalOutputTokens ?? 0),
      totalCachedInputTokens: Number(traceAgg?.totalCachedInputTokens ?? 0),
      totalEstimatedCostUsd: roundUsd(Number(traceAgg?.totalEstimatedCostUsd ?? 0)),
      toolSpanCount,
      toolSuccessRate:
        toolSpanCount > 0 ? Math.round((toolOkCount / toolSpanCount) * 10_000) / 10_000 : 1,
      byModel,
      byAgent,
    };
  }
}
