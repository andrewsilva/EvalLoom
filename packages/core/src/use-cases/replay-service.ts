import type {
  JsonValue,
  ReplayStepDiff,
  ReplayTraceInput,
  SimulatedToolFixture,
  SpanRecord,
  TraceReplayResult,
} from '@evalloom/contracts';
import { NotFoundError } from '../errors.js';
import type {
  LlmExecutionPort,
  ProjectRepository,
  TelemetryRepository,
} from '../ports/repositories.js';
import { estimateSpanCost } from '../pricing/model-pricing.js';

export interface ReplayServiceDeps {
  projects: ProjectRepository;
  telemetry: TelemetryRepository;
  llm: LlmExecutionPort;
}

function tryParseJson(raw: string): JsonValue {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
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

function stringifyOutput(value: JsonValue | null): string {
  if (value === null) {
    return '';
  }
  return typeof value === 'string' ? value.trim() : JSON.stringify(value);
}

function buildStubReason(span: SpanRecord): string {
  switch (span.sideEffectHint) {
    case 'mutating':
      return 'Blocked live execution (mutating side effect) — replayed recorded fixture safely';
    case 'external':
      return 'Blocked live execution (external side effect) — replayed recorded fixture safely';
    case 'read_only':
      return 'Simulated from recorded read-only fixture for deterministic replay';
    default:
      return 'Simulated from recorded tool fixture (safe replay default)';
  }
}

export class ReplayService {
  constructor(private readonly deps: ReplayServiceDeps) {}

  async replayTrace(
    projectId: string,
    traceId: string,
    input: ReplayTraceInput
  ): Promise<TraceReplayResult> {
    const project = await this.deps.projects.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project "${projectId}" not found`);
    }

    const detail = await this.deps.telemetry.getTraceDetail(projectId, traceId);
    if (!detail) {
      throw new NotFoundError(`Trace "${traceId}" not found`);
    }

    const orderedSpans = [...detail.spans].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const toolSpans = orderedSpans.filter((s) => s.kind === 'tool');
    const llmSpans = orderedSpans.filter((s) => s.kind === 'llm');

    // Never auto-execute tool spans during replay; all tools run against recorded fixtures.
    const simulatedTools: SimulatedToolFixture[] = toolSpans.map((span) => ({
      externalSpanId: span.externalSpanId,
      toolName: span.name,
      sideEffectHint: span.sideEffectHint,
      originalStatus: span.status,
      stubbedReason: buildStubReason(span),
      recordedInput: span.inputPayload,
      recordedOutput: span.outputPayload,
    }));

    const sideEffectsBlocked = toolSpans.filter(
      (s) => s.sideEffectHint === 'mutating' || s.sideEffectHint === 'external'
    ).length;

    const targetSteps: SpanRecord[] = llmSpans.length > 0 ? llmSpans : orderedSpans.slice(0, 1);

    const fixtureContextText =
      simulatedTools.length > 0
        ? JSON.stringify(
            simulatedTools.map((t) => ({
              tool: t.toolName,
              status: t.originalStatus,
              output: t.recordedOutput,
            }))
          )
        : '';

    const llmSteps: ReplayStepDiff[] = [];
    let replayTotalDurationMs = 0;
    let replayTotalCostUsd = 0;

    for (const step of targetSteps) {
      const systemPrompt =
        input.systemPromptOverride ??
        `You are replaying span "${step.name}" from trace "${detail.name}" in deterministic safe mode. Respond concisely in JSON when appropriate.`;

      const userPayload = {
        spanName: step.name,
        input: step.inputPayload ?? detail.metadata,
        ...(fixtureContextText ? { recordedToolFixtures: JSON.parse(fixtureContextText) } : {}),
      };

      const completion = await this.deps.llm.complete({
        provider: input.provider,
        model: input.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(userPayload) },
        ],
        temperature: input.temperature,
        maxTokens: input.maxTokens,
        baseUrl: input.baseUrl,
        jsonMode:
          step.outputPayload !== null &&
          typeof step.outputPayload === 'object' &&
          !Array.isArray(step.outputPayload),
      });

      const cost = estimateSpanCost({
        provider: input.provider,
        model: input.model,
        inputTokens: completion.usage.inputTokens,
        outputTokens: completion.usage.outputTokens,
        cachedInputTokens: completion.usage.cachedInputTokens,
      });

      const parsedReplayOutput = tryParseJson(completion.content);
      const outputChanged =
        stringifyOutput(step.outputPayload) !== stringifyOutput(parsedReplayOutput);

      replayTotalDurationMs += completion.latencyMs;
      replayTotalCostUsd += cost.estimatedCostUsd;

      llmSteps.push({
        originalSpanId: step.externalSpanId,
        spanName: step.name,
        originalProvider: step.provider,
        originalModel: step.model,
        replayProvider: input.provider,
        replayModel: completion.model,
        originalOutput: step.outputPayload,
        replayOutput: parsedReplayOutput,
        originalDurationMs: step.durationMs,
        replayDurationMs: completion.latencyMs,
        originalCostUsd: step.estimatedCostUsd,
        replayCostUsd: cost.estimatedCostUsd,
        replayUsage: completion.usage,
        outputChanged,
      });
    }

    const roundedReplayCost = Number(replayTotalCostUsd.toFixed(6));
    const costDeltaUsd = Number((roundedReplayCost - detail.estimatedCostUsd).toFixed(6));
    const latencyDeltaMs = replayTotalDurationMs - detail.durationMs;

    return {
      originalTraceId: detail.id,
      originalTraceName: detail.name,
      mode: input.mode,
      sideEffectsBlocked,
      replayedAt: new Date().toISOString(),
      originalDurationMs: detail.durationMs,
      replayDurationMs: replayTotalDurationMs,
      latencyDeltaMs,
      originalCostUsd: detail.estimatedCostUsd,
      replayCostUsd: roundedReplayCost,
      costDeltaUsd,
      simulatedTools,
      llmSteps,
      summary: `Replayed ${llmSteps.length} LLM step(s) on ${input.provider}/${input.model} with ${simulatedTools.length} simulated tool fixture(s) (${sideEffectsBlocked} mutating/external side effect(s) blocked).`,
    };
  }
}
