import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { createEvalLoomClient } from '../packages/sdk/dist/index.js';

/**
 * Reproducible micro-benchmark measuring @evalloom/sdk instrumentation overhead:
 * - AsyncLocalStorage span context propagation
 * - Edge secret/PII redaction on realistic payloads
 * - Bounded queue batching + loopback HTTP ingestion
 *
 * Run with: pnpm bench:sdk (after pnpm build)
 */
async function main(): Promise<void> {
  const iterations = Number(process.env.BENCH_ITERATIONS ?? '2000');

  let batchesReceived = 0;
  const collector = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      batchesReceived += 1;
      res.statusCode = 202;
      res.setHeader('content-type', 'application/json');
      res.end('{"accepted":1,"rejected":0,"errors":[]}');
    });
  });

  await new Promise<void>((resolve) => collector.listen(0, '127.0.0.1', () => resolve()));
  const port = (collector.address() as AddressInfo).port;

  const baselineStart = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    await Promise.resolve({ ticketId: `TCK-${i}`, ok: true });
  }
  const baselineMs = performance.now() - baselineStart;

  const client = createEvalLoomClient({
    endpoint: `http://127.0.0.1:${port}`,
    apiKey: 'evl_live_benchmark_key_12345',
    agentName: 'bench-agent',
    captureMode: 'redacted',
    batchSize: 200,
    maxQueueSize: iterations + 500,
    flushIntervalMs: 0,
  });

  const memBefore = process.memoryUsage().heapUsed;
  const sdkStart = performance.now();

  for (let i = 0; i < iterations; i += 1) {
    await client.llmSpan(
      {
        name: 'openai.chat',
        provider: 'openai',
        model: 'gpt-4o-mini',
        input: {
          prompt: `Classify ticket #${i} for user${i}@example.com with sk-proj-benchmark1234567890abcdef`,
          apiKey: 'secret-token',
        },
      },
      async (span) => {
        span.setUsage({ inputTokens: 120, outputTokens: 32 });
        span.setOutput({ category: 'billing', priority: 'high' });
        return { ticketId: `TCK-${i}`, ok: true };
      }
    );
  }

  const enqueueMs = performance.now() - sdkStart;
  await client.shutdown();
  const totalWithFlushMs = performance.now() - sdkStart;
  const memAfter = process.memoryUsage().heapUsed;

  collector.closeAllConnections();
  await new Promise<void>((resolve) => collector.close(() => resolve()));

  const stats = client.getStats();
  const perSpanEnqueueUs = ((enqueueMs - baselineMs) / iterations) * 1000;
  const throughputSpansPerSec = Math.round((iterations / totalWithFlushMs) * 1000);

  console.log('=== EvalLoom SDK Overhead Benchmark ===');
  console.log(
    `Environment : Node ${process.version} | ${os.platform()} ${os.arch()} | ${os.cpus()[0]?.model ?? 'unknown CPU'}`
  );
  console.log(`Iterations  : ${iterations} spans (captureMode=redacted, batchSize=200)`);
  console.log(`Baseline    : ${baselineMs.toFixed(2)} ms`);
  console.log(
    `SDK Enqueue : ${enqueueMs.toFixed(2)} ms (${perSpanEnqueueUs.toFixed(1)} us/span overhead incl. edge redaction)`
  );
  console.log(
    `With Flush  : ${totalWithFlushMs.toFixed(2)} ms (${batchesReceived} HTTP batches, ${throughputSpansPerSec} spans/sec)`
  );
  console.log(
    `Delivery    : enqueued=${stats.enqueued} flushed=${stats.flushed} dropped=${stats.dropped} failed=${stats.failedBatches}`
  );
  console.log(`Heap Delta  : ${((memAfter - memBefore) / (1024 * 1024)).toFixed(2)} MB`);
  console.log(
    'Limitations : Loopback HTTP collector (no DB write latency); single-process Node.js event loop.'
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
