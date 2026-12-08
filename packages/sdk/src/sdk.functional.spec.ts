import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { GEN_AI_ATTRIBUTES, IngestBatchRequestSchema, type IngestSpan } from '@evalloom/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { createEvalLoomClient } from './client.js';
import { runRegressionGate } from './regression-gate.js';
import type { SdkErrorContext } from './types.js';

interface RecordedRequest {
  method: string;
  url: string;
  authorization?: string;
  body: unknown;
}

interface TestCollectorServer {
  url: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

async function startCollectorServer(
  handler?: (
    req: RecordedRequest,
    attemptIndex: number
  ) => { status: number; body?: unknown; delayMs?: number }
): Promise<TestCollectorServer> {
  const requests: RecordedRequest[] = [];

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let parsedBody: unknown = undefined;
      if (rawBody.length > 0) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = rawBody;
        }
      }

      const recorded: RecordedRequest = {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        authorization:
          typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
        body: parsedBody,
      };
      requests.push(recorded);

      const decision = handler
        ? handler(recorded, requests.length)
        : { status: 202, body: { accepted: 1, rejected: 0, errors: [] } };

      const respond = () => {
        res.statusCode = decision.status;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(decision.body ?? {}));
      };

      if (decision.delayMs && decision.delayMs > 0) {
        setTimeout(respond, decision.delayMs);
      } else {
        respond();
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe('@evalloom/sdk — Functional Suite', () => {
  const serversToClose: TestCollectorServer[] = [];

  afterEach(async () => {
    while (serversToClose.length > 0) {
      const server = serversToClose.pop();
      if (server) {
        await server.close();
      }
    }
  });

  it('propagates parent-child AsyncLocalStorage context across parallel traces and redacts secrets at the edge', async () => {
    const collector = await startCollectorServer();
    serversToClose.push(collector);

    const client = createEvalLoomClient({
      endpoint: collector.url,
      apiKey: 'evl_live_testkey1234567890',
      agentName: 'research-agent',
      agentVersion: '1.2.0',
      captureMode: 'redacted',
      flushIntervalMs: 0,
      batchSize: 50,
    });

    // Build a circular object to ensure edge serializer never throws
    const circularInput: Record<string, unknown> = {
      query: 'Find orders for alice@example.com with sk-proj-secret1234567890abcdef',
      apiKey: 'must-never-leave-process',
    };
    circularInput.self = circularInput;

    // Run two concurrent traces to prove AsyncLocalStorage isolation
    const [resultA, resultB] = await Promise.all([
      client.trace(
        { name: 'trace-A', input: circularInput, metadata: { run: 'A' } },
        async (root) => {
          const llmOutput = await client.llmSpan(
            {
              name: 'openai.chat',
              provider: 'openai',
              model: 'gpt-4o-mini',
              input: { authorization: 'Bearer super-secret-jwt-token' },
            },
            async (llm) => {
              llm.setUsage({ inputTokens: 120, outputTokens: 45 });
              llm.setOutput({ text: 'Contact alice@example.com' });
              return 'ok-A';
            }
          );

          await client.toolSpan(
            {
              name: 'db.query',
              sideEffectHint: 'read_only',
              input: { id: 1 },
            },
            async (tool) => {
              tool.setOutput({ rows: 3 });
            }
          );

          root.setOutput({ done: llmOutput });
          return llmOutput;
        }
      ),
      client.trace({ name: 'trace-B', metadata: { run: 'B' } }, async () => {
        await client.toolSpan({ name: 'cache.get', sideEffectHint: 'read_only' }, async () => {
          return null;
        });
        return 'ok-B';
      }),
    ]);

    expect(resultA).toBe('ok-A');
    expect(resultB).toBe('ok-B');

    await client.shutdown();

    expect(collector.requests).toHaveLength(1);
    const req = collector.requests[0]!;
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/v1/ingest/batch');
    expect(req.authorization).toBe('Bearer evl_live_testkey1234567890');

    // Contract verification: payload sent on the wire must strictly match API schema
    const parsedBatch = IngestBatchRequestSchema.parse(req.body);
    expect(parsedBatch.spans).toHaveLength(5);

    const byName = new Map<string, IngestSpan>(parsedBatch.spans.map((s) => [s.name, s]));
    const traceA = byName.get('trace-A')!;
    const llmA = byName.get('openai.chat')!;
    const toolA = byName.get('db.query')!;
    const traceB = byName.get('trace-B')!;
    const toolB = byName.get('cache.get')!;

    // Strict parent-child hierarchy & isolation between concurrent traces
    expect(traceA.parentSpanId).toBeNull();
    expect(llmA.externalTraceId).toBe(traceA.externalTraceId);
    expect(llmA.parentSpanId).toBe(traceA.externalSpanId);
    expect(toolA.externalTraceId).toBe(traceA.externalTraceId);
    expect(toolA.parentSpanId).toBe(traceA.externalSpanId);

    expect(traceB.externalTraceId).not.toBe(traceA.externalTraceId);
    expect(toolB.externalTraceId).toBe(traceB.externalTraceId);
    expect(toolB.parentSpanId).toBe(traceB.externalSpanId);

    // OTel GenAI attributes populated automatically
    expect(llmA.attributes[GEN_AI_ATTRIBUTES.SYSTEM]).toBe('openai');
    expect(llmA.attributes[GEN_AI_ATTRIBUTES.REQUEST_MODEL]).toBe('gpt-4o-mini');
    expect(toolA.attributes[GEN_AI_ATTRIBUTES.TOOL_NAME]).toBe('db.query');

    // Edge privacy: raw secrets/PII never reached the wire
    const wireJson = JSON.stringify(req.body);
    expect(wireJson).not.toContain('must-never-leave-process');
    expect(wireJson).not.toContain('sk-proj-secret');
    expect(wireJson).not.toContain('super-secret-jwt-token');
    expect(wireJson).not.toContain('alice@example.com');
    expect(wireJson).toContain('[CIRCULAR]');

    expect(client.getStats()).toEqual({
      enqueued: 5,
      flushed: 5,
      dropped: 0,
      failedBatches: 0,
      queueSize: 0,
    });
  });

  it('retries transient HTTP 503 responses and succeeds without retrying 401', async () => {
    const flakyCollector = await startCollectorServer((_req, attempt) => {
      if (attempt <= 2) {
        return { status: 503, body: { error: { code: 'UNAVAILABLE' } } };
      }
      return { status: 202, body: { accepted: 1, rejected: 0, errors: [] } };
    });
    serversToClose.push(flakyCollector);

    const errors: Array<{ message: string; context: SdkErrorContext }> = [];
    const client = createEvalLoomClient({
      endpoint: flakyCollector.url,
      apiKey: 'evl_live_retrytest123456',
      flushIntervalMs: 0,
      maxRetries: 2,
      retryBaseDelayMs: 5,
      onError: (err, ctx) => errors.push({ message: err.message, context: ctx }),
    });

    await client.trace({ name: 'recoverable-run' }, async () => 'done');
    await client.shutdown();

    expect(flakyCollector.requests).toHaveLength(3);
    expect(errors).toHaveLength(0);
    expect(client.getStats().flushed).toBe(1);
    expect(client.getStats().failedBatches).toBe(0);

    // 401 Unauthorized must NOT be retried
    const authFailCollector = await startCollectorServer(() => ({
      status: 401,
      body: { error: { code: 'UNAUTHORIZED' } },
    }));
    serversToClose.push(authFailCollector);

    const authErrors: SdkErrorContext[] = [];
    const badKeyClient = createEvalLoomClient({
      endpoint: authFailCollector.url,
      apiKey: 'evl_live_revokedkey123456',
      flushIntervalMs: 0,
      maxRetries: 3,
      retryBaseDelayMs: 5,
      onError: (_err, ctx) => authErrors.push(ctx),
    });

    await badKeyClient.trace({ name: 'unauthorized-run' }, async () => 'still-works');
    await badKeyClient.shutdown();

    expect(authFailCollector.requests).toHaveLength(1);
    expect(authErrors).toEqual([
      expect.objectContaining({ operation: 'flush', statusCode: 401, attempt: 1 }),
    ]);
    expect(badKeyClient.getStats().failedBatches).toBe(1);
    expect(badKeyClient.getStats().dropped).toBe(1);
  });

  it('remains strictly fail-open on unreachable collector, timeout, queue overflow, and rethrows host errors intact', async () => {
    // 1. Unreachable endpoint + throwing onError callback must NEVER break host execution
    const unreachableClient = createEvalLoomClient({
      endpoint: 'http://127.0.0.1:1',
      apiKey: 'evl_live_offline123456789',
      flushIntervalMs: 0,
      maxRetries: 0,
      requestTimeoutMs: 200,
      onError: () => {
        throw new Error('Buggy user onError handler');
      },
    });

    const hostResult = await unreachableClient.trace({ name: 'offline-safe' }, async () => 42);
    expect(hostResult).toBe(42);
    expect(await unreachableClient.registerAgent({ name: 'offline-agent' })).toBeNull();
    await expect(unreachableClient.shutdown()).resolves.toBeUndefined();
    expect(unreachableClient.getStats().failedBatches).toBe(1);

    // 2. Bounded queue drops oldest spans on overflow without throwing
    const slowCollector = await startCollectorServer(() => ({
      status: 202,
      delayMs: 300,
    }));
    serversToClose.push(slowCollector);

    const overflowEvents: SdkErrorContext[] = [];
    const boundedClient = createEvalLoomClient({
      endpoint: slowCollector.url,
      apiKey: 'evl_live_overflow12345678',
      flushIntervalMs: 0,
      batchSize: 5,
      maxQueueSize: 5,
      maxRetries: 0,
      requestTimeoutMs: 50,
      onError: (_err, ctx) => overflowEvents.push(ctx),
    });

    for (let i = 0; i < 4; i += 1) {
      await boundedClient.span({ name: `step-${i}` }, async () => i);
    }
    expect(boundedClient.getStats().queueSize).toBe(4);
    await boundedClient.shutdown();
    expect(overflowEvents.some((ctx) => ctx.operation === 'flush')).toBe(true);

    // 3. Host errors are captured with redaction AND rethrown unchanged
    const collector = await startCollectorServer();
    serversToClose.push(collector);

    const errorClient = createEvalLoomClient({
      endpoint: collector.url,
      apiKey: 'evl_live_errcapture12345',
      flushIntervalMs: 0,
    });

    const originalError = new Error('Downstream failed for bob@example.com');
    await expect(
      errorClient.trace({ name: 'failing-agent' }, async () => {
        throw originalError;
      })
    ).rejects.toBe(originalError);

    await errorClient.shutdown();

    const parsed = IngestBatchRequestSchema.parse(collector.requests[0]!.body);
    expect(parsed.spans[0]?.status).toBe('error');
    expect(parsed.spans[0]?.error?.message).not.toContain('bob@example.com');
    expect(parsed.spans[0]?.error?.message).toContain('[REDACTED]');
  });

  it('returns CI exitCode 0 on passing comparison and exitCode 1 on detected regression', async () => {
    const baselineId = '00000000-0000-4000-8000-000000000001';
    const candidateId = '00000000-0000-4000-8000-000000000002';

    const gateServer = await startCollectorServer((req) => {
      const regressed = req.url.includes('maxPassRateDrop=0.01');
      return {
        status: 200,
        body: {
          baselineRunId: baselineId,
          candidateRunId: candidateId,
          baselineName: 'baseline-v1',
          candidateName: 'candidate-v2',
          passed: !regressed,
          regressionDetected: regressed,
          summary: regressed ? 'Regression detected in pass_rate' : 'All gates passed',
          checks: [
            {
              metric: 'pass_rate',
              baselineValue: 1,
              candidateValue: regressed ? 0.8 : 1,
              delta: regressed ? -0.2 : 0,
              passed: !regressed,
              thresholdDescription: 'Max drop <= 1.0%',
            },
          ],
          byEvaluator: [],
        },
      };
    });
    serversToClose.push(gateServer);

    const passOutcome = await runRegressionGate({
      endpoint: gateServer.url,
      projectId: '00000000-0000-4000-8000-000000000099',
      baselineRunId: baselineId,
      candidateRunId: candidateId,
    });
    expect(passOutcome.exitCode).toBe(0);
    expect(passOutcome.report).toContain('PASSED');

    const failOutcome = await runRegressionGate({
      endpoint: gateServer.url,
      projectId: '00000000-0000-4000-8000-000000000099',
      baselineRunId: baselineId,
      candidateRunId: candidateId,
      maxPassRateDrop: 0.01,
    });
    expect(failOutcome.exitCode).toBe(1);
    expect(failOutcome.report).toContain('FAILED');
  });
});
