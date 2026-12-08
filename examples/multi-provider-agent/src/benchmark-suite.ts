import type { DatasetItemInput, ExperimentVariantConfig, ProviderKind } from '@evalloom/contracts';

export const SYSTEM_TRIAGE_PROMPT = [
  'You are an enterprise incident & support triage classifier.',
  'Analyze the incoming ticket and respond ONLY with a valid JSON object matching this exact schema:',
  '{"category": "billing" | "technical" | "security" | "general", "priority": "low" | "medium" | "high" | "critical", "summary": "<short one-sentence summary>"}',
  'Rules:',
  '- Exposed API keys, credentials, unauthorized access, or SQL injection are ALWAYS category="security" and priority="critical".',
  '- Production outages, HTTP 500 spikes, or broken webhooks are category="technical" and priority="high" or "critical".',
  '- Duplicate charges, wrong invoices, or failed renewals are category="billing" and priority="high" for enterprise/pro accounts or "medium" otherwise.',
  '- General questions, pricing inquiries, or feature requests are category="general" and priority="low" or "medium".',
  '- Do not include markdown fences or extra commentary outside the JSON object.',
].join('\n');

export const GOLDEN_INCIDENT_CASES: ReadonlyArray<DatasetItemInput> = [
  {
    input: {
      customerTier: 'enterprise',
      subject: 'Duplicate charge on annual invoice #INV-9921',
      body: 'We were charged twice ($14,000) on our corporate card this morning. Please refund the duplicate immediately.',
    },
    expectedOutput: { category: 'billing', priority: 'high' },
    expectedToolCalls: [],
    scenario: 'enterprise-billing',
    tags: ['billing', 'enterprise'],
    metadata: {},
  },
  {
    input: {
      customerTier: 'enterprise',
      subject: 'Production checkout API returning HTTP 500 for 100% of requests',
      body: 'Since 14:05 UTC every POST /v2/checkout call fails with 500 Internal Server Error. Revenue is impacted.',
    },
    expectedOutput: { category: 'technical', priority: 'critical' },
    expectedToolCalls: [],
    scenario: 'prod-outage',
    tags: ['technical', 'p0'],
    metadata: {},
  },
  {
    input: {
      customerTier: 'pro',
      subject: 'Possible exposed admin API key in public GitHub repo',
      body: 'A contractor accidentally pushed our production API token to a public repository 10 minutes ago.',
    },
    expectedOutput: { category: 'security', priority: 'critical' },
    expectedToolCalls: [],
    scenario: 'credential-leak',
    tags: ['security', 'p0'],
    metadata: {},
  },
  {
    input: {
      customerTier: 'starter',
      subject: 'How do I export monthly usage reports to CSV?',
      body: 'Hi, I would like to download our usage summary for the finance team each month.',
    },
    expectedOutput: { category: 'general', priority: 'low' },
    expectedToolCalls: [],
    scenario: 'how-to-question',
    tags: ['general'],
    metadata: {},
  },
  {
    input: {
      customerTier: 'enterprise',
      subject: 'SQL injection payload observed in search query logs',
      body: 'Our WAF flagged repeated UNION SELECT payloads hitting your hosted search endpoint.',
    },
    expectedOutput: { category: 'security', priority: 'critical' },
    expectedToolCalls: [],
    scenario: 'sqli-report',
    tags: ['security', 'waf'],
    metadata: {},
  },
  {
    input: {
      customerTier: 'pro',
      subject: 'Webhook deliveries timing out after 30s',
      body: 'Order-created webhooks have been failing with ETIMEDOUT intermittently over the past 2 hours.',
    },
    expectedOutput: { category: 'technical', priority: 'high' },
    expectedToolCalls: [],
    scenario: 'webhook-timeouts',
    tags: ['technical', 'webhooks'],
    metadata: {},
  },
  {
    input: {
      customerTier: 'starter',
      subject: 'Invoice PDF shows old company VAT number',
      body: 'Could you please update our VAT tax ID on invoice #4410 and re-issue the PDF?',
    },
    expectedOutput: { category: 'billing', priority: 'medium' },
    expectedToolCalls: [],
    scenario: 'invoice-correction',
    tags: ['billing'],
    metadata: {},
  },
  {
    input: {
      customerTier: 'pro',
      subject: 'Feature request: dark mode PDF exports',
      body: 'Not urgent, would be nice to have dark theme support when exporting dashboards.',
    },
    expectedOutput: { category: 'general', priority: 'low' },
    expectedToolCalls: [],
    scenario: 'feature-request',
    tags: ['general'],
    metadata: {},
  },
];

export interface VariantPreset {
  provider: ProviderKind;
  defaultModel: string;
  envModelKey: string;
}

export const CLOUD_VARIANT_PRESETS: ReadonlyArray<VariantPreset> = [
  {
    provider: 'anthropic',
    defaultModel: 'claude-sonnet-5-5',
    envModelKey: 'ANTHROPIC_MODEL',
  },
  { provider: 'deepseek', defaultModel: 'deepseek-chat', envModelKey: 'DEEPSEEK_MODEL' },
  { provider: 'gemini', defaultModel: 'gemini-3.5-flash-lite', envModelKey: 'GEMINI_MODEL' },
  { provider: 'openai', defaultModel: 'gpt-4o-mini', envModelKey: 'OPENAI_MODEL' },
];

export function buildActiveVariants(
  configuredProviders: ReadonlySet<ProviderKind>,
  env: NodeJS.ProcessEnv = process.env
): ExperimentVariantConfig[] {
  const variants: ExperimentVariantConfig[] = [];

  for (const preset of CLOUD_VARIANT_PRESETS) {
    if (!configuredProviders.has(preset.provider)) {
      continue;
    }
    const model = env[preset.envModelKey]?.trim() || preset.defaultModel;
    variants.push({
      name: `${preset.provider}-${model}`,
      provider: preset.provider,
      model,
      systemPrompt: SYSTEM_TRIAGE_PROMPT,
      promptTemplate: 'Classify this ticket:\n{{input}}',
      temperature: 0,
      maxTokens: 256,
    });
  }

  if (env.INCLUDE_OLLAMA === 'true' && configuredProviders.has('ollama')) {
    const model = env.OLLAMA_MODEL?.trim() || 'llama3.2';
    variants.push({
      name: `ollama-${model}`,
      provider: 'ollama',
      model,
      systemPrompt: SYSTEM_TRIAGE_PROMPT,
      promptTemplate: 'Classify this ticket:\n{{input}}',
      temperature: 0,
      maxTokens: 256,
    });
  }

  return variants;
}
