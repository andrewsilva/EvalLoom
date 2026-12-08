import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultProviderRegistry } from './registry.js';

interface WireCapture {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

describe('@evalloom/providers — Multi-Provider Functional Suite (Real HTTP Wire)', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
      }
    }
  });

  async function startStubProvider(
    responder: (capture: WireCapture) => { status: number; body: unknown }
  ): Promise<{ baseUrl: string; captures: WireCapture[] }> {
    const captures: WireCapture[] = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const capture: WireCapture = {
          url: req.url ?? '/',
          headers: req.headers,
          body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
        };
        captures.push(capture);
        const decision = responder(capture);
        res.statusCode = decision.status;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(decision.body));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    servers.push(server);
    const port = (server.address() as AddressInfo).port;
    return { baseUrl: `http://127.0.0.1:${port}`, captures };
  }

  it('normalizes OpenAI, DeepSeek, Anthropic, Gemini, and Ollama wire protocols cleanly', async () => {
    const server = await startStubProvider((capture) => {
      if (capture.url.endsWith('/chat/completions')) {
        return {
          status: 200,
          body: {
            model: capture.body.model,
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: '{"category":"billing"}',
                  tool_calls: [
                    { id: 'call_1', function: { name: 'crm.lookup', arguments: '{"id":1}' } },
                  ],
                },
              },
            ],
            usage: {
              prompt_tokens: 100,
              completion_tokens: 25,
              prompt_tokens_details: { cached_tokens: 10 },
            },
          },
        };
      }

      if (capture.url.endsWith('/v1/messages')) {
        return {
          status: 200,
          body: {
            model: 'claude-3-5-haiku',
            stop_reason: 'end_turn',
            content: [
              { type: 'text', text: '{"category":"technical"}' },
              { type: 'tool_use', id: 'tu_1', name: 'logs.search', input: { service: 'api' } },
            ],
            usage: { input_tokens: 80, output_tokens: 30, cache_read_input_tokens: 5 },
          },
        };
      }

      if (capture.url.includes(':generateContent')) {
        return {
          status: 200,
          body: {
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    { text: '{"category":"general"}' },
                    { functionCall: { name: 'kb.query', args: { topic: 'faq' } } },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 60, candidatesTokenCount: 20 },
          },
        };
      }

      if (capture.url.endsWith('/api/chat')) {
        return {
          status: 200,
          body: {
            model: 'llama3.2',
            done_reason: 'stop',
            message: {
              content: '{"category":"billing"}',
              tool_calls: [{ function: { name: 'crm.lookup', arguments: { id: 1 } } }],
            },
            prompt_eval_count: 90,
            eval_count: 18,
          },
        };
      }

      return { status: 404, body: { error: 'not found' } };
    });

    const registry = createDefaultProviderRegistry({
      OPENAI_API_KEY: 'sk-test-openai',
      OPENAI_BASE_URL: `${server.baseUrl}/v1`,
      ANTHROPIC_API_KEY: 'sk-ant-test',
      ANTHROPIC_BASE_URL: server.baseUrl,
      GEMINI_API_KEY: 'gm-test-key',
      GEMINI_BASE_URL: server.baseUrl,
      DEEPSEEK_API_KEY: 'ds-test-key',
      DEEPSEEK_BASE_URL: `${server.baseUrl}/v1`,
      OLLAMA_BASE_URL: server.baseUrl,
    });

    const catalog = registry.getCatalog();
    expect(catalog.map((c) => c.provider)).toEqual([
      'openai',
      'anthropic',
      'gemini',
      'deepseek',
      'ollama',
      'openai_compatible',
    ]);
    expect(catalog.find((c) => c.provider === 'ollama')?.isLocal).toBe(true);

    const openaiRes = await registry.complete({
      provider: 'openai',
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Classify ticket' }],
      jsonMode: true,
    });
    expect(openaiRes.usage).toEqual({ inputTokens: 100, outputTokens: 25, cachedInputTokens: 10 });
    expect(openaiRes.toolCalls[0]?.name).toBe('crm.lookup');

    const deepseekRes = await registry.complete({
      provider: 'deepseek',
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: 'Classify ticket' }],
    });
    expect(deepseekRes.provider).toBe('deepseek');

    const anthropicRes = await registry.complete({
      provider: 'anthropic',
      model: 'claude-3-5-haiku',
      messages: [
        { role: 'system', content: 'Return JSON' },
        { role: 'user', content: 'Server 500' },
      ],
    });
    expect(anthropicRes.usage).toEqual({ inputTokens: 80, outputTokens: 30, cachedInputTokens: 5 });
    expect(anthropicRes.toolCalls[0]?.name).toBe('logs.search');

    const geminiRes = await registry.complete({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      messages: [
        { role: 'system', content: 'Return JSON' },
        { role: 'user', content: 'Pricing?' },
      ],
    });
    expect(geminiRes.usage).toEqual({ inputTokens: 60, outputTokens: 20, cachedInputTokens: 0 });
    expect(geminiRes.toolCalls[0]?.name).toBe('kb.query');

    const ollamaRes = await registry.complete({
      provider: 'ollama',
      model: 'llama3.2',
      messages: [{ role: 'user', content: 'Classify invoice' }],
      jsonMode: true,
    });
    expect(ollamaRes.usage).toEqual({ inputTokens: 90, outputTokens: 18, cachedInputTokens: 0 });
    expect(ollamaRes.toolCalls[0]?.name).toBe('crm.lookup');

    // Verify wire auth headers were sent cleanly for each provider
    expect(server.captures[0]?.headers.authorization).toBe('Bearer sk-test-openai');
    expect(server.captures[2]?.headers['x-api-key']).toBe('sk-ant-test');
    expect(server.captures[3]?.headers['x-goog-api-key']).toBe('gm-test-key');
  });

  it('rejects unconfigured cloud providers clearly without crashing', async () => {
    const registry = createDefaultProviderRegistry({});
    await expect(
      registry.complete({
        provider: 'openai',
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'hi' }],
      })
    ).rejects.toThrow(/API key is not configured/);
  });
});
