#!/usr/bin/env node
import { runRegressionGate } from './regression-gate.js';

function getArg(args: ReadonlyArray<string>, flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) {
    return undefined;
  }
  return args[index + 1];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const endpoint =
    getArg(args, '--endpoint') ?? process.env.EVALLOOM_ENDPOINT ?? 'http://localhost:3100';
  const projectId = getArg(args, '--project') ?? process.env.EVALLOOM_PROJECT_ID;
  const baselineRunId = getArg(args, '--baseline');
  const candidateRunId = getArg(args, '--candidate');
  const maxPassRateDrop = getArg(args, '--max-pass-rate-drop');
  const maxLatencyIncreasePct = getArg(args, '--max-latency-increase');
  const maxCostIncreasePct = getArg(args, '--max-cost-increase');
  const jsonOutput = args.includes('--json');

  if (!projectId || !baselineRunId || !candidateRunId) {
    console.error(
      'Usage: evalloom-gate --project <uuid> --baseline <runId> --candidate <runId> [--endpoint <url>] [--max-pass-rate-drop 0.02] [--json]'
    );
    process.exit(2);
  }

  const outcome = await runRegressionGate({
    endpoint,
    projectId,
    baselineRunId,
    candidateRunId,
    apiKey: process.env.EVALLOOM_API_KEY,
    ...(maxPassRateDrop !== undefined ? { maxPassRateDrop: Number(maxPassRateDrop) } : {}),
    ...(maxLatencyIncreasePct !== undefined
      ? { maxLatencyIncreasePct: Number(maxLatencyIncreasePct) }
      : {}),
    ...(maxCostIncreasePct !== undefined ? { maxCostIncreasePct: Number(maxCostIncreasePct) } : {}),
  });

  if (jsonOutput) {
    console.log(JSON.stringify(outcome.comparison, null, 2));
  } else {
    console.log(outcome.report);
  }

  process.exit(outcome.exitCode);
}

main().catch((error: unknown) => {
  console.error('[EvalLoom Gate Error]', error instanceof Error ? error.message : String(error));
  process.exit(2);
});
