import type { EvaluationRunDetail } from '@evalloom/contracts';
import { describe, expect, it } from 'vitest';
import { evaluateObservation } from './evaluators.js';
import { parseDatasetJsonl } from './jsonl-parser.js';
import { evaluateWithLlmJudge } from './llm-judge.js';
import { compareEvaluationRuns } from './regression.js';

describe('@evalloom/evaluations — Deterministic Engine', () => {
  const baseObservation = {
    datasetItemId: '00000000-0000-4000-8000-000000000001',
    actualOutput: { category: 'billing', priority: 'high', reply: 'Invoice #8821 resolved.' },
    toolCalls: [
      { name: 'crm.lookup_customer', status: 'ok' as const },
      { name: 'helpdesk.save_draft', status: 'ok' as const },
    ],
    durationMs: 420,
    estimatedCostUsd: 0.0004,
  };

  it('evaluates exact_match, contains, regex, json_schema, tool_call_accuracy, latency, and cost deterministically', () => {
    const item = {
      expectedOutput: { category: 'BILLING', priority: 'high' },
      expectedToolCalls: ['crm.lookup_customer', 'helpdesk.save_draft'],
    };

    const exact = evaluateObservation(
      { type: 'exact_match', fieldPath: 'category', caseSensitive: false, trim: true },
      item,
      baseObservation
    );
    expect(exact.passed).toBe(true);
    expect(exact.score).toBe(1);

    const contains = evaluateObservation(
      {
        type: 'contains',
        substrings: ['Invoice #8821', 'resolved'],
        matchAll: true,
        caseSensitive: false,
      },
      item,
      baseObservation
    );
    expect(contains.passed).toBe(true);

    const regex = evaluateObservation(
      { type: 'regex', pattern: 'invoice #\\d+', flags: 'i' },
      item,
      baseObservation
    );
    expect(regex.passed).toBe(true);

    const schemaOk = evaluateObservation(
      {
        type: 'json_schema',
        requiredFields: ['category', 'priority'],
        fieldTypes: { category: 'string', priority: 'string' },
      },
      item,
      baseObservation
    );
    expect(schemaOk.passed).toBe(true);

    const schemaFail = evaluateObservation(
      {
        type: 'json_schema',
        requiredFields: ['category', 'ticketScore'],
        fieldTypes: { priority: 'number' },
      },
      item,
      baseObservation
    );
    expect(schemaFail.passed).toBe(false);
    expect(schemaFail.score).toBeCloseTo(1 / 3, 3);

    const toolsOk = evaluateObservation(
      { type: 'tool_call_accuracy', ordered: true, requireZeroToolErrors: true },
      item,
      baseObservation
    );
    expect(toolsOk.passed).toBe(true);

    const toolsError = evaluateObservation(
      { type: 'tool_call_accuracy', ordered: false, requireZeroToolErrors: true },
      item,
      {
        ...baseObservation,
        toolCalls: [
          { name: 'crm.lookup_customer', status: 'error' },
          { name: 'helpdesk.save_draft', status: 'ok' },
        ],
      }
    );
    expect(toolsError.passed).toBe(false);
    expect(toolsError.score).toBe(0.5);

    const latencyFail = evaluateObservation(
      { type: 'latency_threshold', maxDurationMs: 250 },
      item,
      baseObservation
    );
    expect(latencyFail.passed).toBe(false);
    expect(latencyFail.score).toBeLessThan(1);

    const costOk = evaluateObservation(
      { type: 'cost_threshold', maxCostUsd: 0.001 },
      item,
      baseObservation
    );
    expect(costOk.passed).toBe(true);
  });

  it('parses valid JSONL datasets and reports line numbers on malformed input', () => {
    const jsonl = [
      JSON.stringify({
        input: { q: 'hi' },
        expectedOutput: { a: 'hello' },
        expectedToolCalls: ['crm.lookup'],
      }),
      JSON.stringify({
        input: { q: 'refund' },
        expectedOutput: { a: 'billing' },
        scenario: 'billing',
      }),
    ].join('\n');

    const items = parseDatasetJsonl(jsonl);
    expect(items).toHaveLength(2);
    expect(items[0]?.expectedToolCalls).toEqual(['crm.lookup']);
    expect(items[1]?.scenario).toBe('billing');

    expect(() => parseDatasetJsonl('{"input":"ok"}\nnot-json')).toThrow(/line 2/);
  });

  it('detects quality, latency, and cost regressions when comparing candidate vs baseline runs', () => {
    const now = '2026-12-08T12:00:00.000Z';
    const baseRun: EvaluationRunDetail = {
      id: '00000000-0000-4000-8000-000000000010',
      projectId: '00000000-0000-4000-8000-000000000099',
      datasetId: '00000000-0000-4000-8000-000000000088',
      datasetName: 'triage-v1',
      name: 'baseline-gpt4o-mini',
      status: 'completed',
      agentName: 'triage-agent',
      agentVersion: '1.0.0',
      provider: 'openai',
      model: 'gpt-4o-mini',
      promptVersion: 'v1',
      isBaseline: true,
      totalItems: 2,
      totalEvaluations: 2,
      passedEvaluations: 2,
      passRate: 1,
      avgScore: 1,
      avgDurationMs: 400,
      totalEstimatedCostUsd: 0.002,
      evaluators: [{ type: 'exact_match', caseSensitive: false, trim: true }],
      metadata: {},
      createdAt: now,
      results: [
        {
          id: '00000000-0000-4000-8000-000000000101',
          runId: '00000000-0000-4000-8000-000000000010',
          datasetItemId: '00000000-0000-4000-8000-000000000001',
          traceId: null,
          evaluatorName: 'exact_match',
          evaluatorType: 'exact_match',
          evaluatorVersion: '2026.12.0',
          passed: true,
          score: 1,
          reason: 'ok',
          durationMs: 400,
          estimatedCostUsd: 0.001,
          details: {},
          createdAt: now,
        },
      ],
    };

    const regressedCandidate: EvaluationRunDetail = {
      ...baseRun,
      id: '00000000-0000-4000-8000-000000000020',
      name: 'candidate-prompt-v2',
      isBaseline: false,
      passedEvaluations: 1,
      passRate: 0.5,
      avgScore: 0.5,
      avgDurationMs: 700,
      totalEstimatedCostUsd: 0.004,
      results: [
        {
          ...baseRun.results[0]!,
          id: '00000000-0000-4000-8000-000000000201',
          runId: '00000000-0000-4000-8000-000000000020',
          passed: false,
          score: 0,
        },
      ],
    };

    const comparison = compareEvaluationRuns(baseRun, regressedCandidate, {
      maxPassRateDrop: 0.05,
      maxLatencyIncreasePct: 0.25,
      maxCostIncreasePct: 0.25,
    });

    expect(comparison.passed).toBe(false);
    expect(comparison.regressionDetected).toBe(true);
    expect(comparison.checks.filter((c) => !c.passed).map((c) => c.metric)).toEqual([
      'pass_rate',
      'avg_score',
      'latency',
      'cost',
    ]);
    expect(comparison.byEvaluator[0]?.delta).toBe(-1);
  });

  it('evaluates outputs with pluggable LLM-as-a-judge and handles malformed verdicts safely', async () => {
    const verdict = await evaluateWithLlmJudge(
      {
        type: 'llm_judge',
        name: 'politeness-rubric',
        provider: 'ollama',
        model: 'llama3.2',
        rubric: 'Output must classify billing accurately and remain polite.',
        passThreshold: 0.75,
      },
      {
        input: { ticket: 'Duplicate invoice' },
        expectedOutput: { category: 'billing' },
        context: null,
      },
      baseObservation,
      {
        async complete(req) {
          return {
            provider: req.provider,
            model: req.model,
            content: '```json\n{"score": 0.92, "passed": true, "reason": "Accurate and polite"}\n```',
            toolCalls: [],
            usage: { inputTokens: 120, outputTokens: 24, cachedInputTokens: 0 },
            latencyMs: 85,
            finishReason: 'stop',
          };
        },
      }
    );

    expect(verdict.passed).toBe(true);
    expect(verdict.score).toBe(0.92);
    expect(verdict.evaluatorName).toBe('politeness-rubric');

    const malformed = await evaluateWithLlmJudge(
      {
        type: 'llm_judge',
        provider: 'ollama',
        model: 'llama3.2',
        rubric: 'Score output',
        passThreshold: 0.7,
      },
      { input: 'x', expectedOutput: 'y', context: null },
      baseObservation,
      {
        async complete(req) {
          return {
            provider: req.provider,
            model: req.model,
            content: 'not valid json at all',
            toolCalls: [],
            usage: { inputTokens: 10, outputTokens: 5, cachedInputTokens: 0 },
            latencyMs: 12,
            finishReason: 'stop',
          };
        },
      }
    );

    expect(malformed.passed).toBe(false);
    expect(malformed.score).toBe(0);
  });
});
