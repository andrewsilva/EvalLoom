import type {
  DatasetItem,
  EvaluationObservation,
  EvaluatorConfig,
  LlmCompletionRequest,
  LlmCompletionResponse,
} from '@evalloom/contracts';
import { EVALUATOR_ENGINE_VERSION, type EvaluatedOutcome } from './evaluators.js';

export type LlmJudgeEvaluatorConfig = Extract<EvaluatorConfig, { type: 'llm_judge' }>;

export interface LlmJudgeCompleter {
  complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse>;
}

interface ParsedJudgeVerdict {
  score: number;
  passed: boolean;
  reason: string;
}

function parseJudgeVerdict(rawContent: string, passThreshold: number): ParsedJudgeVerdict | null {
  const trimmed = rawContent.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenceMatch?.[1] ? fenceMatch[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    const rawScore = Number(parsed.score);
    if (!Number.isFinite(rawScore)) {
      return null;
    }
    const clampedScore = Math.max(0, Math.min(1, Number(rawScore.toFixed(4))));
    const passed =
      typeof parsed.passed === 'boolean' ? parsed.passed : clampedScore >= passThreshold;
    const reason =
      typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
        ? parsed.reason.trim().slice(0, 1000)
        : `Judge scored output ${clampedScore}`;

    return { score: clampedScore, passed, reason };
  } catch {
    return null;
  }
}

export async function evaluateWithLlmJudge(
  config: LlmJudgeEvaluatorConfig,
  item: Pick<DatasetItem, 'input' | 'expectedOutput' | 'context'>,
  observation: EvaluationObservation,
  completer: LlmJudgeCompleter
): Promise<EvaluatedOutcome> {
  const evaluatorName = config.name ?? `llm_judge:${config.model}`;

  const systemPrompt = [
    'You are an impartial AI evaluation judge.',
    'Evaluate the candidate output against the rubric, input, and expected output.',
    'Respond ONLY with a valid JSON object matching: {"score": number between 0 and 1, "passed": boolean, "reason": string}.',
  ].join(' ');

  const userPrompt = JSON.stringify(
    {
      rubric: config.rubric,
      passThreshold: config.passThreshold,
      input: item.input,
      expectedOutput: item.expectedOutput,
      context: item.context,
      actualOutput: observation.actualOutput ?? null,
    },
    null,
    2
  );

  try {
    const response = await completer.complete({
      provider: config.provider,
      model: config.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0,
      maxTokens: 300,
      jsonMode: true,
    });

    const verdict = parseJudgeVerdict(response.content, config.passThreshold);
    if (!verdict) {
      return {
        evaluatorName,
        evaluatorType: 'llm_judge',
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed: false,
        score: 0,
        reason: 'LLM judge returned non-JSON or malformed verdict payload',
        details: {
          judgeProvider: config.provider,
          judgeModel: config.model,
        },
      };
    }

    return {
      evaluatorName,
      evaluatorType: 'llm_judge',
      evaluatorVersion: EVALUATOR_ENGINE_VERSION,
      passed: verdict.passed,
      score: verdict.score,
      reason: verdict.reason,
      details: {
        judgeProvider: config.provider,
        judgeModel: response.model,
        judgeLatencyMs: response.latencyMs,
        judgeInputTokens: response.usage.inputTokens,
        judgeOutputTokens: response.usage.outputTokens,
      },
    };
  } catch (err) {
    return {
      evaluatorName,
      evaluatorType: 'llm_judge',
      evaluatorVersion: EVALUATOR_ENGINE_VERSION,
      passed: false,
      score: 0,
      reason: `LLM judge invocation failed: ${err instanceof Error ? err.message : String(err)}`,
      details: {
        judgeProvider: config.provider,
        judgeModel: config.model,
      },
    };
  }
}
