import type { LlmCompletionRequest, LlmCompletionResponse } from '@evalloom/contracts';
import {
  AgentService,
  EvaluationService,
  ExperimentService,
  ProjectService,
  ReplayService,
  TelemetryService,
  type LlmExecutionPort,
} from '@evalloom/core';
import { createDefaultProviderRegistry } from '@evalloom/providers';
import { createApp } from './app.js';
import { InMemoryJobQueue } from './queue/job-queue.js';
import {
  InMemoryAgentRepository,
  InMemoryApiKeyRepository,
  InMemoryEvaluationRepository,
  InMemoryExperimentRepository,
  InMemoryProjectRepository,
  InMemoryTelemetryRepository,
} from './test-support/in-memory-repositories.js';

function createDemoLlmPort(): LlmExecutionPort {
  const realRegistry = createDefaultProviderRegistry();

  return {
    getCatalog() {
      return realRegistry.getCatalog();
    },
    async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
      // Deterministic demo simulator so users can click "Run Experiment" in dev:demo without paid API keys.
      const userText = request.messages.map((m) => m.content).join(' ').toLowerCase();
      const isBilling = userText.includes('invoice') || userText.includes('billing');
      const isTechnical = userText.includes('500') || userText.includes('webhook');

      const category = isBilling
        ? 'billing'
        : isTechnical && request.provider !== 'ollama'
          ? 'technical'
          : isTechnical && request.model.includes('qwen')
            ? 'technical'
            : 'general';
      const priority = category === 'general' ? 'medium' : 'high';
      const latencyMs =
        request.provider === 'ollama' ? 340 : request.provider === 'gemini' ? 490 : 640;

      return {
        provider: request.provider,
        model: request.model,
        content: JSON.stringify({ category, priority }),
        toolCalls:
          category === 'general'
            ? [{ name: 'crm.lookup_customer', argumentsJson: '{}' }]
            : [
                { name: 'crm.lookup_customer', argumentsJson: '{}' },
                { name: 'helpdesk.save_draft', argumentsJson: '{}' },
              ],
        usage: {
          inputTokens: 210,
          outputTokens: 32,
          cachedInputTokens: 0,
        },
        latencyMs,
        finishReason: 'stop',
      };
    },
  };
}

/**
 * Local visual demo & E2E server backed by real Fastify 5 + real @evalloom/core services
 * with pre-seeded telemetry so the dashboard can be inspected even without PostgreSQL running.
 * For production or persistent local development, use `src/server.ts` with PostgreSQL.
 */
async function main(): Promise<void> {
  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? '3100');

  const projects = new InMemoryProjectRepository();
  const apiKeys = new InMemoryApiKeyRepository();
  const agents = new InMemoryAgentRepository();
  const telemetry = new InMemoryTelemetryRepository(agents);
  const evaluations = new InMemoryEvaluationRepository();
  const experiments = new InMemoryExperimentRepository(evaluations);

  const demoLlm = createDemoLlmPort();
  const projectService = new ProjectService({ projects, apiKeys });
  const agentService = new AgentService({ projects, agents });
  const telemetryService = new TelemetryService({ agents, telemetry });
  const evaluationService = new EvaluationService({
    projects,
    telemetry,
    evaluations,
    llm: demoLlm,
  });
  const experimentService = new ExperimentService({
    projects,
    evaluations: evaluationService,
    experiments,
    llm: demoLlm,
  });
  const replayService = new ReplayService({
    projects,
    telemetry,
    llm: demoLlm,
  });
  const jobQueue = new InMemoryJobQueue({
    evaluationService,
    experimentService,
  });

  // Seed realistic sample project & executions through real domain use cases
  const supportProject = await projectService.createProject({
    name: 'Support Triage Demo',
    slug: 'support-triage-demo',
    description: 'Hybrid cloud/local customer support agent (redacted capture)',
    captureMode: 'redacted',
  });

  const demoKey = await projectService.createApiKey(supportProject.id, {
    name: 'demo-sdk-key',
  });

  await agentService.registerAgent(supportProject.id, {
    name: 'support-triage-agent',
    version: '0.1.0',
    description: 'Multi-step support triage agent combining Ollama + OpenAI',
    framework: 'custom',
    defaultModel: 'gpt-4o-mini',
    environment: 'development',
    tags: ['support', 'hybrid-llm'],
    metadata: {},
  });

  await telemetryService.ingestBatch(supportProject, {
    spans: [
      {
        externalTraceId: 'demo-trace-ok',
        externalSpanId: 'demo-root-1',
        parentSpanId: null,
        agentName: 'support-triage-agent',
        agentVersion: '0.1.0',
        name: 'support.triage.run',
        kind: 'agent',
        status: 'ok',
        startedAt: '2026-12-08T10:00:00.000Z',
        endedAt: '2026-12-08T10:00:01.240Z',
        retryCount: 0,
        attributes: { 'gen_ai.agent.name': 'support-triage-agent' },
        input: {
          ticketId: 'TCK-1001',
          customerEmail: 'alice@example.com',
          body: 'Invoice mismatch with token sk-proj-demo1234567890abcdef',
        },
        output: { priority: 'high', category: 'billing' },
        traceMetadata: { ticketId: 'TCK-1001', channel: 'email' },
      },
      {
        externalTraceId: 'demo-trace-ok',
        externalSpanId: 'demo-tool-crm',
        parentSpanId: 'demo-root-1',
        agentName: 'support-triage-agent',
        agentVersion: '0.1.0',
        name: 'crm.lookup_customer',
        kind: 'tool',
        status: 'ok',
        startedAt: '2026-12-08T10:00:00.040Z',
        endedAt: '2026-12-08T10:00:00.220Z',
        retryCount: 0,
        sideEffectHint: 'read_only',
        attributes: { 'gen_ai.tool.name': 'crm.lookup_customer' },
        input: { customerEmail: 'alice@example.com' },
        output: { tier: 'enterprise', openTickets: 2 },
      },
      {
        externalTraceId: 'demo-trace-ok',
        externalSpanId: 'demo-llm-ollama',
        parentSpanId: 'demo-root-1',
        agentName: 'support-triage-agent',
        agentVersion: '0.1.0',
        name: 'ollama.classify_ticket',
        kind: 'llm',
        status: 'ok',
        provider: 'ollama',
        model: 'llama3.2',
        startedAt: '2026-12-08T10:00:00.240Z',
        endedAt: '2026-12-08T10:00:00.460Z',
        retryCount: 0,
        usage: { inputTokens: 180, outputTokens: 28, cachedInputTokens: 0 },
        attributes: {},
        input: { subject: 'Duplicate invoice on enterprise account' },
        output: { category: 'billing', priority: 'high' },
      },
      {
        externalTraceId: 'demo-trace-ok',
        externalSpanId: 'demo-llm-openai',
        parentSpanId: 'demo-root-1',
        agentName: 'support-triage-agent',
        agentVersion: '0.1.0',
        name: 'openai.draft_reply',
        kind: 'llm',
        status: 'ok',
        provider: 'openai',
        model: 'gpt-4o-mini',
        startedAt: '2026-12-08T10:00:00.480Z',
        endedAt: '2026-12-08T10:00:01.080Z',
        retryCount: 0,
        usage: { inputTokens: 420, outputTokens: 96, cachedInputTokens: 64 },
        attributes: {},
        input: { apiKey: 'should-be-redacted', category: 'billing' },
        output: { reply: 'Prioritized your billing request as high priority.' },
      },
      {
        externalTraceId: 'demo-trace-ok',
        externalSpanId: 'demo-tool-draft',
        parentSpanId: 'demo-root-1',
        agentName: 'support-triage-agent',
        agentVersion: '0.1.0',
        name: 'helpdesk.save_draft',
        kind: 'tool',
        status: 'ok',
        startedAt: '2026-12-08T10:00:01.090Z',
        endedAt: '2026-12-08T10:00:01.210Z',
        retryCount: 0,
        sideEffectHint: 'mutating',
        attributes: { 'gen_ai.tool.name': 'helpdesk.save_draft' },
        output: { saved: true, draftId: 'draft-TCK-1001' },
      },
      {
        externalTraceId: 'demo-trace-error',
        externalSpanId: 'demo-root-2',
        parentSpanId: null,
        agentName: 'support-triage-agent',
        agentVersion: '0.1.0',
        name: 'support.triage.run',
        kind: 'agent',
        status: 'error',
        startedAt: '2026-12-08T10:05:00.000Z',
        endedAt: '2026-12-08T10:05:00.620Z',
        retryCount: 0,
        attributes: { 'gen_ai.agent.name': 'support-triage-agent' },
        error: {
          name: 'Error',
          message: 'CRM timeout while looking up bob@example.com',
          retryable: true,
        },
        traceMetadata: { ticketId: 'TCK-1002' },
      },
      {
        externalTraceId: 'demo-trace-error',
        externalSpanId: 'demo-tool-crm-fail',
        parentSpanId: 'demo-root-2',
        agentName: 'support-triage-agent',
        agentVersion: '0.1.0',
        name: 'crm.lookup_customer',
        kind: 'tool',
        status: 'error',
        startedAt: '2026-12-08T10:05:00.050Z',
        endedAt: '2026-12-08T10:05:00.600Z',
        retryCount: 2,
        sideEffectHint: 'read_only',
        attributes: { 'gen_ai.tool.name': 'crm.lookup_customer' },
        error: {
          name: 'TimeoutError',
          message: 'CRM timeout while looking up bob@example.com',
          retryable: true,
        },
      },
    ],
  });

  // Seed a regression dataset and two evaluation runs (Cloud Baseline vs Local Ollama Candidate)
  const triageDataset = await evaluationService.createDataset(supportProject.id, {
    name: 'support-triage-regression',
    version: '1.0.0',
    description: 'Golden regression cases for billing & technical triage',
    tags: ['regression', 'support'],
    metadata: {},
  });

  const seededItems = await evaluationService.importDatasetItems(
    supportProject.id,
    triageDataset.id,
    {
      items: [
        {
          input: { subject: 'Duplicate invoice #8821', tier: 'enterprise' },
          expectedOutput: { category: 'billing', priority: 'high' },
          expectedToolCalls: ['crm.lookup_customer', 'helpdesk.save_draft'],
          scenario: 'enterprise-billing',
          tags: ['billing'],
          metadata: {},
        },
        {
          input: { subject: 'Webhook consumer HTTP 500', tier: 'pro' },
          expectedOutput: { category: 'technical', priority: 'high' },
          expectedToolCalls: ['crm.lookup_customer', 'helpdesk.save_draft'],
          scenario: 'technical-outage',
          tags: ['technical'],
          metadata: {},
        },
      ],
    }
  );

  const sharedEvaluators = [
    { type: 'exact_match' as const, name: 'category-match', fieldPath: 'category', caseSensitive: false, trim: true },
    {
      type: 'json_schema' as const,
      name: 'triage-schema',
      requiredFields: ['category', 'priority'],
      fieldTypes: { category: 'string' as const, priority: 'string' as const },
    },
    { type: 'tool_call_accuracy' as const, name: 'tool-accuracy', ordered: false, requireZeroToolErrors: true },
    { type: 'latency_threshold' as const, name: 'sla-latency', maxDurationMs: 1200 },
  ];

  await evaluationService.runEvaluation(supportProject.id, {
    datasetId: triageDataset.id,
    name: 'baseline-gpt4o-mini-v1',
    agentName: 'support-triage-agent',
    agentVersion: '0.1.0',
    provider: 'openai',
    model: 'gpt-4o-mini',
    promptVersion: 'v1.0',
    markAsBaseline: true,
    evaluators: sharedEvaluators,
    observations: [
      {
        datasetItemId: seededItems[0]!.id,
        actualOutput: { category: 'billing', priority: 'high' },
        toolCalls: [
          { name: 'crm.lookup_customer', status: 'ok' },
          { name: 'helpdesk.save_draft', status: 'ok' },
        ],
        durationMs: 680,
        estimatedCostUsd: 0.00042,
      },
      {
        datasetItemId: seededItems[1]!.id,
        actualOutput: { category: 'technical', priority: 'high' },
        toolCalls: [
          { name: 'crm.lookup_customer', status: 'ok' },
          { name: 'helpdesk.save_draft', status: 'ok' },
        ],
        durationMs: 740,
        estimatedCostUsd: 0.00048,
      },
    ],
    metadata: {},
  });

  await evaluationService.runEvaluation(supportProject.id, {
    datasetId: triageDataset.id,
    name: 'candidate-ollama-llama32',
    agentName: 'support-triage-agent',
    agentVersion: '0.2.0-rc1',
    provider: 'ollama',
    model: 'llama3.2',
    promptVersion: 'v1.1',
    markAsBaseline: false,
    evaluators: sharedEvaluators,
    observations: [
      {
        datasetItemId: seededItems[0]!.id,
        actualOutput: { category: 'billing', priority: 'high' },
        toolCalls: [
          { name: 'crm.lookup_customer', status: 'ok' },
          { name: 'helpdesk.save_draft', status: 'ok' },
        ],
        durationMs: 390,
        estimatedCostUsd: 0,
      },
      {
        datasetItemId: seededItems[1]!.id,
        actualOutput: { category: 'general', priority: 'medium' },
        toolCalls: [{ name: 'crm.lookup_customer', status: 'ok' }],
        durationMs: 420,
        estimatedCostUsd: 0,
      },
    ],
    metadata: {},
  });

  // Seed a comparative Cloud vs Local experiment
  await experimentService.runExperiment(supportProject.id, {
    name: 'Cloud vs Local Triage Benchmark',
    description: 'Compares OpenAI gpt-4o-mini, Gemini 2.5 Flash, and local Ollama models on regression dataset',
    datasetId: triageDataset.id,
    markFirstAsBaseline: false,
    evaluators: sharedEvaluators,
    variants: [
      {
        name: 'openai-gpt4o-mini',
        provider: 'openai',
        model: 'gpt-4o-mini',
        systemPrompt: 'Classify support tickets into JSON {category, priority}.',
        promptTemplate: '{{input}}',
        temperature: 0.1,
        maxTokens: 256,
      },
      {
        name: 'ollama-qwen25-7b',
        provider: 'ollama',
        model: 'qwen2.5:7b',
        systemPrompt: 'Classify support tickets into JSON {category, priority}.',
        promptTemplate: '{{input}}',
        temperature: 0.1,
        maxTokens: 256,
      },
      {
        name: 'ollama-llama32',
        provider: 'ollama',
        model: 'llama3.2',
        systemPrompt: 'Classify support tickets into JSON {category, priority}.',
        promptTemplate: '{{input}}',
        temperature: 0.1,
        maxTokens: 256,
      },
    ],
    metadata: { seeded: true },
  });

  const app = await createApp({
    dependencies: {
      projectService,
      agentService,
      telemetryService,
      evaluationService,
      experimentService,
      replayService,
      jobQueue,
      healthCheck: async () => true,
    },
    config: {
      nodeEnv: 'development',
      host,
      port,
      logLevel: 'warn',
      corsOrigins: '*',
      rateLimitMax: 2000,
    },
  });

  await app.listen({ host, port });
  console.log(`EvalLoom Demo API listening on http://${host}:${port}`);
  console.log(`OpenAPI Docs: http://${host}:${port}/docs`);
  console.log(`Seeded project "${supportProject.slug}" API key: ${demoKey.rawKey}`);
}

main().catch((error: unknown) => {
  console.error('Failed to start EvalLoom Demo API:', error);
  process.exit(1);
});
