import { RegressionComparisonSchema, type RegressionComparison } from '@evalloom/contracts';

export interface RegressionGateOptions {
  endpoint: string;
  projectId: string;
  baselineRunId: string;
  candidateRunId: string;
  maxPassRateDrop?: number;
  maxLatencyIncreasePct?: number;
  maxCostIncreasePct?: number;
  apiKey?: string;
  timeoutMs?: number;
  fetchImpl?: typeof globalThis.fetch;
}

export interface RegressionGateOutcome {
  exitCode: 0 | 1;
  comparison: RegressionComparison;
  report: string;
}

export function formatRegressionGateReport(comparison: RegressionComparison): string {
  const header = comparison.passed
    ? `[PASS] EvalLoom Regression Gate PASSED`
    : `[FAIL] EvalLoom Regression Gate FAILED (regression detected)`;

  const lines: string[] = [
    header,
    `Baseline : ${comparison.baselineName} (${comparison.baselineRunId})`,
    `Candidate: ${comparison.candidateName} (${comparison.candidateRunId})`,
    `Summary  : ${comparison.summary}`,
    '',
    'Gate Checks:',
  ];

  for (const check of comparison.checks) {
    const icon = check.passed ? 'PASS' : 'FAIL';
    lines.push(
      `  [${icon}] ${check.metric.padEnd(10)} baseline=${check.baselineValue} candidate=${check.candidateValue} delta=${check.delta} (${check.thresholdDescription})`
    );
  }

  if (comparison.byEvaluator.length > 0) {
    lines.push('', 'Per-Evaluator Pass Rate Delta:');
    for (const row of comparison.byEvaluator) {
      const pct = `${row.delta >= 0 ? '+' : ''}${(row.delta * 100).toFixed(1)}%`;
      lines.push(
        `  - ${row.evaluatorName} (${row.evaluatorType}): ${(row.baselinePassRate * 100).toFixed(1)}% -> ${(row.candidatePassRate * 100).toFixed(1)}% (${pct})`
      );
    }
  }

  return lines.join('\n');
}

export async function runRegressionGate(
  options: RegressionGateOptions
): Promise<RegressionGateOutcome> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const baseUrl = options.endpoint.replace(/\/+$/, '');
  const params = new URLSearchParams({
    baselineRunId: options.baselineRunId,
    candidateRunId: options.candidateRunId,
  });

  if (options.maxPassRateDrop !== undefined) {
    params.set('maxPassRateDrop', String(options.maxPassRateDrop));
  }
  if (options.maxLatencyIncreasePct !== undefined) {
    params.set('maxLatencyIncreasePct', String(options.maxLatencyIncreasePct));
  }
  if (options.maxCostIncreasePct !== undefined) {
    params.set('maxCostIncreasePct', String(options.maxCostIncreasePct));
  }

  const headers: Record<string, string> = {};
  if (options.apiKey) {
    headers.authorization = `Bearer ${options.apiKey}`;
  }

  const response = await fetchImpl(
    `${baseUrl}/v1/projects/${encodeURIComponent(options.projectId)}/evaluations/compare?${params.toString()}`,
    {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    }
  );

  if (!response.ok) {
    throw new Error(`EvalLoom regression gate request failed with HTTP ${response.status}`);
  }

  const raw = (await response.json()) as unknown;
  const comparison = RegressionComparisonSchema.parse(raw);

  return {
    exitCode: comparison.passed ? 0 : 1,
    comparison,
    report: formatRegressionGateReport(comparison),
  };
}
