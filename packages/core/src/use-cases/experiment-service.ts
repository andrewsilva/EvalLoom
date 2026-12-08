import type {
  CreateExperimentInput,
  EvaluationObservation,
  ExperimentDetail,
  ExperimentHighlights,
  ExperimentSummary,
  JsonValue,
  ProviderCatalogEntry,
} from '@evalloom/contracts';
import { NotFoundError, ValidationError } from '../errors.js';
import type {
  ExperimentRepository,
  LlmExecutionPort,
  NewExperimentVariantStorageRecord,
  ProjectRepository,
} from '../ports/repositories.js';
import { estimateSpanCost } from '../pricing/model-pricing.js';
import type { EvaluationService } from './evaluation-service.js';

export interface ExperimentServiceDeps {
  projects: ProjectRepository;
  evaluations: EvaluationService;
  experiments: ExperimentRepository;
  llm: LlmExecutionPort;
}

function stringifyInput(value: JsonValue): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function renderPrompt(template: string, input: JsonValue, context: JsonValue | null): string {
  const inputText = stringifyInput(input);
  const contextText = context !== null ? stringifyInput(context) : '';
  return template.replaceAll('{{input}}', inputText).replaceAll('{{context}}', contextText);
}

function tryParseJsonOutput(raw: string): JsonValue {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  // Strip optional markdown code fences (```json ... ```)
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenceMatch?.[1] ? fenceMatch[1].trim() : trimmed;

  if (
    (candidate.startsWith('{') && candidate.endsWith('}')) ||
    (candidate.startsWith('[') && candidate.endsWith(']'))
  ) {
    try {
      return JSON.parse(candidate) as JsonValue;
    } catch {
      return raw;
    }
  }
  return raw;
}

function computeHighlights(
  variants: ReadonlyArray<NewExperimentVariantStorageRecord>
): ExperimentHighlights {
  if (variants.length === 0) {
    return {
      bestQualityVariant: null,
      fastestVariant: null,
      lowestCostVariant: null,
    };
  }

  // Prefer healthy variants (no execution errors) when awarding speed/cost highlights
  const healthy = variants.filter((v) => v.errorCount === 0);
  const pool = healthy.length > 0 ? healthy : variants;

  const byQuality = [...pool].sort((a, b) => {
    if (b.passRate !== a.passRate) {
      return b.passRate - a.passRate;
    }
    if (b.avgScore !== a.avgScore) {
      return b.avgScore - a.avgScore;
    }
    return a.totalEstimatedCostUsd - b.totalEstimatedCostUsd;
  });

  const bySpeed = [...pool].sort((a, b) => a.avgDurationMs - b.avgDurationMs);
  const byCost = [...pool].sort((a, b) => {
    if (a.totalEstimatedCostUsd !== b.totalEstimatedCostUsd) {
      return a.totalEstimatedCostUsd - b.totalEstimatedCostUsd;
    }
    return b.passRate - a.passRate;
  });

  return {
    bestQualityVariant: byQuality[0]?.variantName ?? null,
    fastestVariant: bySpeed[0]?.variantName ?? null,
    lowestCostVariant: byCost[0]?.variantName ?? null,
  };
}

export class ExperimentService {
  constructor(private readonly deps: ExperimentServiceDeps) {}

  listProviders(): ProviderCatalogEntry[] {
    return this.deps.llm.getCatalog();
  }

  async runExperiment(projectId: string, input: CreateExperimentInput): Promise<ExperimentDetail> {
    await this.assertProjectExists(projectId);
    const items = await this.deps.evaluations.listDatasetItems(projectId, input.datasetId);

    if (items.length === 0) {
      throw new ValidationError(
        `Dataset "${input.datasetId}" has no items. Import dataset items before running an experiment.`
      );
    }

    const variantRecords: NewExperimentVariantStorageRecord[] = [];
    const expectsStructuredJson = input.evaluators.some((e) => e.type === 'json_schema');

    for (let i = 0; i < input.variants.length; i += 1) {
      const variant = input.variants[i]!;
      const observations: EvaluationObservation[] = [];
      let totalInputTokens = 0;
      let totalOutputTokens = 0;
      let errorCount = 0;
      let lastErrorMessage: string | null = null;

      for (const item of items) {
        const userPrompt = renderPrompt(variant.promptTemplate, item.input, item.context);
        const startedAt = Date.now();

        try {
          const response = await this.deps.llm.complete({
            provider: variant.provider,
            model: variant.model,
            messages: [
              ...(variant.systemPrompt
                ? [{ role: 'system' as const, content: variant.systemPrompt }]
                : []),
              { role: 'user' as const, content: userPrompt },
            ],
            temperature: variant.temperature,
            maxTokens: variant.maxTokens,
            baseUrl: variant.baseUrl,
            jsonMode: expectsStructuredJson,
          });

          totalInputTokens += response.usage.inputTokens;
          totalOutputTokens += response.usage.outputTokens;

          const cost = estimateSpanCost({
            provider: variant.provider,
            model: variant.model,
            inputTokens: response.usage.inputTokens,
            outputTokens: response.usage.outputTokens,
            cachedInputTokens: response.usage.cachedInputTokens,
          });

          observations.push({
            datasetItemId: item.id,
            actualOutput: tryParseJsonOutput(response.content),
            toolCalls: response.toolCalls.map((tc) => ({ name: tc.name, status: 'ok' as const })),
            durationMs: response.latencyMs,
            estimatedCostUsd: cost.estimatedCostUsd,
          });
        } catch (err) {
          errorCount += 1;
          lastErrorMessage = err instanceof Error ? err.message : String(err);
          observations.push({
            datasetItemId: item.id,
            actualOutput: undefined,
            toolCalls: [],
            durationMs: Math.max(0, Date.now() - startedAt),
            estimatedCostUsd: 0,
          });
        }
      }

      const evalRun = await this.deps.evaluations.runEvaluation(projectId, {
        datasetId: input.datasetId,
        name: `${input.name} — ${variant.name}`,
        provider: variant.provider,
        model: variant.model,
        markAsBaseline: input.markFirstAsBaseline && i === 0,
        evaluators: input.evaluators,
        observations,
        metadata: {
          experimentName: input.name,
          variantName: variant.name,
          ...(lastErrorMessage ? { lastError: lastErrorMessage } : {}),
        },
      });

      variantRecords.push({
        variantName: variant.name,
        provider: variant.provider,
        model: variant.model,
        evaluationRunId: evalRun.id,
        passRate: evalRun.passRate,
        avgScore: evalRun.avgScore,
        avgDurationMs: evalRun.avgDurationMs,
        totalInputTokens,
        totalOutputTokens,
        totalEstimatedCostUsd: evalRun.totalEstimatedCostUsd,
        errorCount,
        config: variant,
      });
    }

    return this.deps.experiments.createExperimentWithVariants({
      projectId,
      datasetId: input.datasetId,
      name: input.name,
      description: input.description ?? null,
      status: 'completed',
      highlights: computeHighlights(variantRecords),
      metadata: input.metadata,
      variants: variantRecords,
    });
  }

  async listExperiments(projectId: string): Promise<ExperimentSummary[]> {
    await this.assertProjectExists(projectId);
    return this.deps.experiments.listExperiments(projectId);
  }

  async getExperimentDetail(projectId: string, experimentId: string): Promise<ExperimentDetail> {
    await this.assertProjectExists(projectId);
    const detail = await this.deps.experiments.getExperimentDetail(projectId, experimentId);
    if (!detail) {
      throw new NotFoundError(`Experiment "${experimentId}" not found`);
    }
    return detail;
  }

  private async assertProjectExists(projectId: string): Promise<void> {
    const project = await this.deps.projects.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project "${projectId}" not found`);
    }
  }
}
