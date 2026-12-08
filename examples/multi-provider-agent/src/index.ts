import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CreatedApiKey,
  Dataset,
  ExperimentDetail,
  Project,
  ProviderCatalogEntry,
  ProviderKind,
  TraceReplayResult,
} from '@evalloom/contracts';
import { createEvalLoomClient, runRegressionGate } from '@evalloom/sdk';
import { buildActiveVariants, GOLDEN_INCIDENT_CASES } from './benchmark-suite.js';

function loadRootEnvFile(): void {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(currentDir, '..', '..', '..', '.env'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
  }
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...init?.headers,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} on ${init?.method ?? 'GET'} ${url}: ${body}`);
  }
  return (await res.json()) as T;
}

async function ensureProject(endpoint: string): Promise<Project> {
  const list = await apiJson<{ items: Project[] }>(`${endpoint}/v1/projects`);
  const existing = list.items.find((p) => p.slug === 'thesis-proof-live');
  if (existing) {
    return existing;
  }

  return apiJson<Project>(`${endpoint}/v1/projects`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Thesis Proof — Live Multi-Provider',
      slug: 'thesis-proof-live',
      description: 'Live benchmark proving Claude vs DeepSeek vs Gemini on real PostgreSQL 18 data',
      captureMode: 'redacted',
    }),
  });
}

async function main(): Promise<void> {
  loadRootEnvFile();

  const endpoint = (process.env.EVALLOOM_ENDPOINT ?? 'http://127.0.0.1:3100').replace(/\/+$/, '');
  console.log(`\n=== EvalLoom Live Multi-Provider Thesis Proof ===`);
  console.log(`Target API: ${endpoint}`);

  // 1. Check API & configured providers
  const providersRes = await apiJson<{ items: ProviderCatalogEntry[] }>(`${endpoint}/v1/providers`);
  const configuredSet = new Set<ProviderKind>(
    providersRes.items.filter((p) => p.configured).map((p) => p.provider)
  );

  const variants = buildActiveVariants(configuredSet);
  if (variants.length === 0) {
    console.error(
      '\nNo cloud LLM API keys detected by the API server.\n' +
        'Add ANTHROPIC_API_KEY, DEEPSEEK_API_KEY, and/or GEMINI_API_KEY to your root .env file,\n' +
        'restart `corepack pnpm --filter @evalloom/api dev`, and re-run this command.'
    );
    process.exit(1);
  }

  console.log(
    `Detected live variants (${variants.length}): ${variants.map((v) => `${v.provider}/${v.model}`).join(', ')}`
  );

  // 2. Ensure project + API key
  const project = await ensureProject(endpoint);
  const apiKey = await apiJson<CreatedApiKey>(`${endpoint}/v1/projects/${project.id}/api-keys`, {
    method: 'POST',
    body: JSON.stringify({ name: `live-study-${Date.now().toString(36)}` }),
  });

  // 3. Proof #1 — Send a real instrumented trace via @evalloom/sdk (with edge redaction + mutating tool)
  const sdk = createEvalLoomClient({
    endpoint,
    apiKey: apiKey.rawKey,
    agentName: 'live-incident-triage',
    agentVersion: '1.0.0',
    captureMode: 'redacted',
    flushIntervalMs: 0,
  });

  const baselineVariant = variants[0]!;
  await sdk.trace(
    {
      name: 'incident.triage.live',
      input: {
        customerEmail: 'cto@enterprise-client.io',
        subject: 'Duplicate charge on annual invoice #INV-9921',
        tokenLeakedInEmail: 'sk-proj-fake1234567890abcdefghij',
      },
      metadata: { study: 'thesis-proof-live' },
    },
    async (root) => {
      await sdk.toolSpan(
        {
          name: 'crm.lookup_account',
          sideEffectHint: 'read_only',
          input: { email: 'cto@enterprise-client.io' },
        },
        async (tool) => {
          tool.setOutput({ tier: 'enterprise', arrUsd: 140000 });
        }
      );

      await sdk.llmSpan(
        {
          name: `${baselineVariant.provider}.classify`,
          provider: baselineVariant.provider,
          model: baselineVariant.model,
          input: {
            customerTier: 'enterprise',
            subject: 'Duplicate charge on annual invoice #INV-9921',
            body: 'We were charged twice ($14,000) on our corporate card this morning.',
          },
        },
        async (llm) => {
          llm.setUsage({ inputTokens: 210, outputTokens: 48 });
          llm.setOutput({
            category: 'billing',
            priority: 'high',
            summary: 'Enterprise customer reported duplicate $14,000 annual invoice charge.',
          });
        }
      );

      await sdk.toolSpan(
        {
          name: 'pagerduty.trigger_escalation',
          sideEffectHint: 'mutating',
          input: { team: 'billing-oncall', severity: 'high' },
        },
        async (tool) => {
          tool.setOutput({ incidentId: 'PD-9901', notified: true });
        }
      );

      root.setOutput({ category: 'billing', priority: 'high' });
    }
  );
  await sdk.shutdown();
  console.log(`\n[1/4] Ingested instrumented trace via @evalloom/sdk:`, sdk.getStats());

  // 4. Proof #2 — Create Golden Dataset (8 cases) & run Multi-Provider Experiment + LLM-as-a-Judge
  const runStamp = new Date().toISOString().slice(11, 19).replaceAll(':', '');
  const dataset = await apiJson<Dataset>(`${endpoint}/v1/projects/${project.id}/datasets`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'incident-triage-golden',
      version: `1.0.${runStamp}`,
      description: '8 realistic enterprise triage cases (billing, outages, security, general)',
      tags: ['live-benchmark', 'multi-provider'],
      metadata: {},
    }),
  });

  await apiJson(`${endpoint}/v1/projects/${project.id}/datasets/${dataset.id}/items/import`, {
    method: 'POST',
    body: JSON.stringify({ items: GOLDEN_INCIDENT_CASES }),
  });

  console.log(
    `\n[2/4] Running LIVE Experiment across ${variants.length} provider(s) x ${GOLDEN_INCIDENT_CASES.length} cases + LLM-as-a-Judge...`
  );

  const experiment = await apiJson<ExperimentDetail>(
    `${endpoint}/v1/projects/${project.id}/experiments`,
    {
      method: 'POST',
      body: JSON.stringify({
        name: `Live Benchmark ${runStamp}`,
        description: `Real API comparison: ${variants.map((v) => `${v.provider}/${v.model}`).join(' vs ')}`,
        datasetId: dataset.id,
        markFirstAsBaseline: true,
        evaluators: [
          {
            type: 'exact_match',
            name: 'category-exact',
            fieldPath: 'category',
            caseSensitive: false,
            trim: true,
          },
          {
            type: 'exact_match',
            name: 'priority-exact',
            fieldPath: 'priority',
            caseSensitive: false,
            trim: true,
          },
          {
            type: 'json_schema',
            name: 'structured-json',
            requiredFields: ['category', 'priority', 'summary'],
            fieldTypes: { category: 'string', priority: 'string', summary: 'string' },
          },
          {
            type: 'latency_threshold',
            name: 'latency-4s',
            maxDurationMs: 4000,
          },
          {
            type: 'llm_judge',
            name: `judge-${baselineVariant.provider}`,
            provider: baselineVariant.provider,
            model: baselineVariant.model,
            rubric:
              'Check if the JSON classification accurately identifies the category, urgency, and provides a clear one-sentence summary.',
            passThreshold: 0.75,
          },
        ],
        variants,
        metadata: { liveProof: true },
      }),
    }
  );

  console.log('\n=== Live Multi-Provider Comparison Matrix ===');
  console.log(
    '| Variant | Provider | Pass Rate | Avg Score | Avg Latency | Tokens (In/Out) | Est. Cost (USD) | Errors |'
  );
  console.log('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const v of experiment.variants) {
    console.log(
      `| ${v.variantName} | ${v.provider} | ${(v.passRate * 100).toFixed(1)}% | ${(v.avgScore * 100).toFixed(1)}% | ${Math.round(v.avgDurationMs)}ms | ${v.totalInputTokens}/${v.totalOutputTokens} | $${v.totalEstimatedCostUsd.toFixed(6)} | ${v.errorCount} |`
    );
  }
  console.log(
    `\nHighlights -> Best Quality: ${experiment.highlights.bestQualityVariant} | Fastest: ${experiment.highlights.fastestVariant} | Lowest Cost: ${experiment.highlights.lowestCostVariant}`
  );

  // Surface exact provider error diagnostics if any variant failed
  for (const v of experiment.variants) {
    if (v.errorCount > 0 && v.evaluationRunId) {
      const runDetail = await apiJson<{ metadata?: Record<string, unknown> }>(
        `${endpoint}/v1/projects/${project.id}/evaluations/runs/${v.evaluationRunId}`
      );
      const lastError = runDetail.metadata?.lastError;
      if (typeof lastError === 'string') {
        console.log(`  [Diagnostic ${v.variantName}]: ${lastError}`);
      }
    }
  }

  // 5. Proof #3 — Run CI Regression Gate comparing Baseline vs every other variant
  const baselineRunId = experiment.variants[0]?.evaluationRunId;
  if (baselineRunId && experiment.variants.length > 1) {
    console.log('\n[3/4] Running CI Regression Gate (evalloom-gate):');
    for (const candidate of experiment.variants.slice(1)) {
      if (!candidate.evaluationRunId) continue;
      const gate = await runRegressionGate({
        endpoint,
        projectId: project.id,
        baselineRunId,
        candidateRunId: candidate.evaluationRunId,
        maxPassRateDrop: 0.05,
        maxLatencyIncreasePct: 0.5,
        maxCostIncreasePct: 0.5,
      });
      console.log(`\n${gate.report}`);
    }
  } else {
    console.log('\n[3/4] Skipping Regression Gate (only 1 provider configured).');
  }

  // 6. Proof #4 — Safe Replay on captured trace with mutating tool blocked
  const traces = await apiJson<{ items: Array<{ id: string }> }>(
    `${endpoint}/v1/projects/${project.id}/traces?limit=1`
  );
  const replayTarget = variants[1] ?? variants[0]!;
  if (traces.items[0]) {
    const replay = await apiJson<TraceReplayResult>(
      `${endpoint}/v1/projects/${project.id}/traces/${traces.items[0].id}/replay`,
      {
        method: 'POST',
        body: JSON.stringify({
          provider: replayTarget.provider,
          model: replayTarget.model,
          mode: 'simulated_tools',
        }),
      }
    );
    console.log(`\n[4/4] Live Safe Replay (${replayTarget.provider}/${replayTarget.model}):`);
    console.log(`  Summary            : ${replay.summary}`);
    console.log(`  Side effects guard : ${replay.sideEffectsBlocked} mutating/external blocked`);
    console.log(
      `  Cost comparison    : $${replay.originalCostUsd.toFixed(6)} -> $${replay.replayCostUsd.toFixed(6)} (delta $${replay.costDeltaUsd.toFixed(6)})`
    );
  }

  console.log(
    `\nDone! Open http://localhost:4200, select project "${project.name}", and inspect Overview, Traces (Safe Replay), Evaluations, and Experiments.\n`
  );
}

main().catch((err: unknown) => {
  console.error('Multi-provider live proof failed:', err);
  process.exit(1);
});
