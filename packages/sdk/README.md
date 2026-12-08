# @evalloom/sdk

Fail-open TypeScript observability, edge PII/secret redaction, and CI regression gate CLI for [EvalLoom](https://github.com/andrewsilva/EvalLoom) — the open-source AI agent evaluation, observability, experimentation, and safe replay platform.

## Key Features

- **Fail-Open by Design:** Bounded in-memory queue, async batched HTTP transport, exponential backoff on transient failures, and zero uncaught crashes if your collector is unreachable.
- **Edge Privacy by Default:** Redacts emails, API keys, Bearer tokens, JWTs, and sensitive fields (`password`, `token`, `secret`, `authorization`) inside the host process before payloads leave your server.
- **Automatic Span Hierarchy:** `AsyncLocalStorage` propagation across nested and concurrent `Promise.all` `agent` / `llm` / `tool` spans with OpenTelemetry `gen_ai.*` attributes.
- **Low Overhead:** Measured **`29.2 µs/span`** enqueue + edge redaction overhead (`9,484 spans/sec` over loopback batches on Node 22).
- **CI Regression Gate CLI (`evalloom-gate`):** Fails pull requests with exit code `1` when a candidate evaluation regresses in pass rate, latency, or cost.

## Install

```bash
npm install @evalloom/sdk
# or
pnpm add @evalloom/sdk
```

## Quickstart

```ts
import { EvalLoomClient } from '@evalloom/sdk';

const evalloom = new EvalLoomClient({
  endpoint: process.env.EVALLOOM_ENDPOINT ?? 'http://localhost:3100',
  apiKey: process.env.EVALLOOM_API_KEY!,
  captureMode: 'redacted', // 'metadata_only' | 'redacted' | 'full'
});

await evalloom.trace(
  { name: 'support.triage', agentName: 'triage-agent', input: { email: 'vip@acme.com' } },
  async () => {
    const account = await evalloom.toolSpan(
      { name: 'crm.lookup', toolName: 'crm.lookup', sideEffectLevel: 'read_only' },
      async () => ({ tier: 'enterprise' })
    );

    return evalloom.llmSpan(
      { name: 'llm.classify', provider: 'anthropic', model: 'claude-sonnet-5-5' },
      async () => ({
        result: { category: 'billing', priority: 'high', tier: account.tier },
        usage: { inputTokens: 180, outputTokens: 42 },
      })
    );
  }
);

await evalloom.shutdown();
```

## CI Regression Gate CLI

```bash
npx evalloom-gate \
  --endpoint http://localhost:3100 \
  --project <project-uuid> \
  --baseline <baseline-run-uuid> \
  --candidate <candidate-run-uuid> \
  --max-pass-rate-drop 0.02 \
  --max-latency-increase 0.25 \
  --max-cost-increase 0.25
```

Exit codes: `0` = passed, `1` = regression detected, `2` = configuration/transport error.

## License

Apache-2.0 — see [EvalLoom](https://github.com/andrewsilva/EvalLoom).
