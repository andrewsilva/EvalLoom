import { createEvalLoomClient } from '@evalloom/sdk';
import { runSupportTriageAgent } from './agent.js';

async function main(): Promise<void> {
  const endpoint = process.env.EVALLOOM_ENDPOINT ?? 'http://localhost:3100';
  const apiKey = process.env.EVALLOOM_API_KEY ?? '';

  const client = createEvalLoomClient({
    endpoint,
    apiKey,
    agentName: 'support-triage-agent',
    agentVersion: '0.1.0',
    captureMode: 'redacted',
    defaultMetadata: {
      environment: process.env.NODE_ENV ?? 'development',
      example: 'basic-agent',
    },
    onError(error, context) {
      console.warn(`[EvalLoom SDK fail-open] ${context.operation}: ${error.message}`);
    },
  });

  if (!apiKey) {
    console.log(
      'EVALLOOM_API_KEY is not set — running in disabled/offline mode (host agent still executes normally).'
    );
  } else {
    await client.registerAgent({
      name: 'support-triage-agent',
      version: '0.1.0',
      description: 'Reference multi-step support triage agent with local + cloud LLM spans',
      framework: 'custom',
      defaultModel: 'gpt-4o-mini',
      environment: 'development',
      tags: ['example', 'support', 'hybrid-llm'],
    });
  }

  // Scenario 1: Successful multi-span execution (CRM lookup + local Ollama + cloud OpenAI + draft save)
  const successResult = await runSupportTriageAgent(client, {
    ticketId: 'TCK-1001',
    customerEmail: 'alice@example.com',
    subject: 'Duplicate invoice on enterprise account',
    body: 'Hi team, please check invoice #8821. Reference token sk-proj-demo1234567890abcdef.',
  });
  console.log('Scenario 1 completed:', successResult);

  // Scenario 2: Tool failure captured automatically without hiding the host error
  try {
    await runSupportTriageAgent(client, {
      ticketId: 'TCK-1002',
      customerEmail: 'bob@example.com',
      subject: 'API returning HTTP 500',
      body: 'Our webhook consumer started failing with 500 errors.',
      simulateCrmFailure: true,
    });
  } catch (err) {
    console.log('Scenario 2 failed as expected:', err instanceof Error ? err.message : String(err));
  }

  await client.shutdown();
  console.log('SDK delivery stats:', client.getStats());
}

main().catch((error: unknown) => {
  console.error('Example agent failed:', error);
  process.exit(1);
});
