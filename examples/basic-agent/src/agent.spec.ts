import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { IngestBatchRequestSchema, type IngestSpan } from '@evalloom/contracts';
import { createEvalLoomClient } from '@evalloom/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { runSupportTriageAgent } from './agent.js';

describe('examples/basic-agent — Functional Verification', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) {
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
      }
    }
  });

  it('instruments full multi-step hybrid-LLM execution and error capture with valid API batches', async () => {
    const receivedSpans: IngestSpan[] = [];

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const parsed = IngestBatchRequestSchema.parse(
          JSON.parse(Buffer.concat(chunks).toString('utf8'))
        );
        receivedSpans.push(...parsed.spans);
        res.statusCode = 202;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ accepted: parsed.spans.length, rejected: 0, errors: [] }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    servers.push(server);
    const port = (server.address() as AddressInfo).port;

    const client = createEvalLoomClient({
      endpoint: `http://127.0.0.1:${port}`,
      apiKey: 'evl_live_exampleagent1234',
      agentName: 'support-triage-agent',
      agentVersion: '0.1.0',
      flushIntervalMs: 0,
    });

    const result = await runSupportTriageAgent(client, {
      ticketId: 'TCK-500',
      customerEmail: 'customer@acme.io',
      subject: 'Invoice mismatch',
      body: 'Please check invoice with key sk-proj-1234567890abcdefghij',
    });

    expect(result.category).toBe('billing');
    expect(result.priority).toBe('high');

    await expect(
      runSupportTriageAgent(client, {
        ticketId: 'TCK-501',
        customerEmail: 'ops@acme.io',
        subject: 'Outage 500',
        body: 'Service down',
        simulateCrmFailure: true,
      })
    ).rejects.toThrow(/CRM timeout/);

    await client.shutdown();

    // Scenario 1 produces 5 spans (1 agent + 2 tool + 2 llm); Scenario 2 produces 2 error spans
    expect(receivedSpans).toHaveLength(7);
    expect(receivedSpans.filter((s) => s.kind === 'llm').map((s) => s.provider)).toEqual([
      'ollama',
      'openai',
    ]);
    expect(receivedSpans.filter((s) => s.status === 'error')).toHaveLength(2);

    const wireText = JSON.stringify(receivedSpans);
    expect(wireText).not.toContain('customer@acme.io');
    expect(wireText).not.toContain('ops@acme.io');
    expect(wireText).not.toContain('sk-proj-1234567890');
  });
});
