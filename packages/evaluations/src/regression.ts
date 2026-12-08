import type {
  EvaluationRunDetail,
  EvaluatorDiff,
  RegressionCheck,
  RegressionComparison,
} from '@evalloom/contracts';

export interface RegressionThresholds {
  maxPassRateDrop: number;
  maxLatencyIncreasePct: number;
  maxCostIncreasePct: number;
}

export function compareEvaluationRuns(
  baseline: EvaluationRunDetail,
  candidate: EvaluationRunDetail,
  thresholds: RegressionThresholds
): RegressionComparison {
  const passRateDelta = Number((candidate.passRate - baseline.passRate).toFixed(4));
  const avgScoreDelta = Number((candidate.avgScore - baseline.avgScore).toFixed(4));
  const latencyDelta = Number((candidate.avgDurationMs - baseline.avgDurationMs).toFixed(2));
  const costDelta = Number(
    (candidate.totalEstimatedCostUsd - baseline.totalEstimatedCostUsd).toFixed(6)
  );

  const latencyIncreasePct =
    baseline.avgDurationMs > 0
      ? (candidate.avgDurationMs - baseline.avgDurationMs) / baseline.avgDurationMs
      : 0;
  const costIncreasePct =
    baseline.totalEstimatedCostUsd > 0
      ? (candidate.totalEstimatedCostUsd - baseline.totalEstimatedCostUsd) /
        baseline.totalEstimatedCostUsd
      : 0;

  const checks: RegressionCheck[] = [
    {
      metric: 'pass_rate',
      baselineValue: baseline.passRate,
      candidateValue: candidate.passRate,
      delta: passRateDelta,
      passed: baseline.passRate - candidate.passRate <= thresholds.maxPassRateDrop,
      thresholdDescription: `Max pass rate drop <= ${(thresholds.maxPassRateDrop * 100).toFixed(1)}%`,
    },
    {
      metric: 'avg_score',
      baselineValue: baseline.avgScore,
      candidateValue: candidate.avgScore,
      delta: avgScoreDelta,
      passed: baseline.avgScore - candidate.avgScore <= thresholds.maxPassRateDrop,
      thresholdDescription: `Max avg score drop <= ${(thresholds.maxPassRateDrop * 100).toFixed(1)}%`,
    },
    {
      metric: 'latency',
      baselineValue: baseline.avgDurationMs,
      candidateValue: candidate.avgDurationMs,
      delta: latencyDelta,
      passed: latencyIncreasePct <= thresholds.maxLatencyIncreasePct,
      thresholdDescription: `Max latency increase <= ${(thresholds.maxLatencyIncreasePct * 100).toFixed(0)}%`,
    },
    {
      metric: 'cost',
      baselineValue: baseline.totalEstimatedCostUsd,
      candidateValue: candidate.totalEstimatedCostUsd,
      delta: costDelta,
      passed: costIncreasePct <= thresholds.maxCostIncreasePct,
      thresholdDescription: `Max cost increase <= ${(thresholds.maxCostIncreasePct * 100).toFixed(0)}%`,
    },
  ];

  const baselineByEval = groupPassRateByEvaluator(baseline);
  const candidateByEval = groupPassRateByEvaluator(candidate);
  const allEvaluatorKeys = new Set([...baselineByEval.keys(), ...candidateByEval.keys()]);

  const byEvaluator: EvaluatorDiff[] = [...allEvaluatorKeys].sort().map((key) => {
    const b = baselineByEval.get(key);
    const c = candidateByEval.get(key);
    const baselinePassRate = b?.passRate ?? 0;
    const candidatePassRate = c?.passRate ?? 0;
    return {
      evaluatorName: b?.evaluatorName ?? c?.evaluatorName ?? key,
      evaluatorType: b?.evaluatorType ?? c?.evaluatorType ?? 'custom',
      baselinePassRate,
      candidatePassRate,
      delta: Number((candidatePassRate - baselinePassRate).toFixed(4)),
    };
  });

  const failedChecks = checks.filter((c) => !c.passed);
  const passed = failedChecks.length === 0;

  return {
    baselineRunId: baseline.id,
    candidateRunId: candidate.id,
    baselineName: baseline.name,
    candidateName: candidate.name,
    passed,
    regressionDetected: !passed,
    summary: passed
      ? `Candidate "${candidate.name}" passed all ${checks.length} regression gates against baseline "${baseline.name}".`
      : `Regression detected in ${failedChecks.map((c) => c.metric).join(', ')} compared to baseline "${baseline.name}".`,
    checks,
    byEvaluator,
  };
}

function groupPassRateByEvaluator(
  run: EvaluationRunDetail
): Map<string, { evaluatorName: string; evaluatorType: string; passRate: number }> {
  const buckets = new Map<
    string,
    { evaluatorName: string; evaluatorType: string; total: number; passed: number }
  >();

  for (const res of run.results) {
    const key = `${res.evaluatorType}::${res.evaluatorName}`;
    const existing = buckets.get(key) ?? {
      evaluatorName: res.evaluatorName,
      evaluatorType: res.evaluatorType,
      total: 0,
      passed: 0,
    };
    existing.total += 1;
    if (res.passed) {
      existing.passed += 1;
    }
    buckets.set(key, existing);
  }

  const output = new Map<
    string,
    { evaluatorName: string; evaluatorType: string; passRate: number }
  >();
  for (const [key, b] of buckets.entries()) {
    output.set(key, {
      evaluatorName: b.evaluatorName,
      evaluatorType: b.evaluatorType,
      passRate: b.total > 0 ? Number((b.passed / b.total).toFixed(4)) : 0,
    });
  }
  return output;
}
