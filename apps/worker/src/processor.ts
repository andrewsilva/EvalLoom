import { AsyncJobPayloadSchema, type AsyncJobResult } from '@evalloom/contracts';
import type { EvaluationService, ExperimentService } from '@evalloom/core';

export interface JobProcessorDeps {
  evaluationService: EvaluationService;
  experimentService: ExperimentService;
}

/**
 * Pure, framework-agnostic job processor shared by BullMQ workers and functional tests.
 * Validates incoming queue payloads strictly with Zod 4 before invoking domain services.
 */
export function createJobProcessor(
  deps: JobProcessorDeps
): (rawPayload: unknown) => Promise<AsyncJobResult> {
  return async (rawPayload: unknown): Promise<AsyncJobResult> => {
    const payload = AsyncJobPayloadSchema.parse(rawPayload);

    switch (payload.type) {
      case 'run_experiment': {
        const detail = await deps.experimentService.runExperiment(payload.projectId, payload.input);
        return {
          resultId: detail.id,
          summary: `Completed experiment "${detail.name}" across ${detail.variants.length} variant(s). Best quality: ${detail.highlights.bestQualityVariant ?? 'n/a'}.`,
        };
      }

      case 'run_evaluation': {
        const detail = await deps.evaluationService.runEvaluation(payload.projectId, payload.input);
        return {
          resultId: detail.id,
          summary: `Completed evaluation "${detail.name}": ${(detail.passRate * 100).toFixed(1)}% pass rate (${detail.passedEvaluations}/${detail.totalEvaluations}).`,
        };
      }
    }
  };
}
