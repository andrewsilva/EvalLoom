import { AgentService, ProjectService, TelemetryService } from '@evalloom/core';
import { createApp } from './app.js';
import {
  InMemoryAgentRepository,
  InMemoryApiKeyRepository,
  InMemoryProjectRepository,
  InMemoryTelemetryRepository,
} from './test-support/in-memory-repositories.js';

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

  const projectService = new ProjectService({ projects, apiKeys });
  const agentService = new AgentService({ projects, agents });
  const telemetryService = new TelemetryService({ agents, telemetry });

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

  const app = await createApp({
    dependencies: {
      projectService,
      agentService,
      telemetryService,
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
