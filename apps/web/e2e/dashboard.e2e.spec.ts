import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const CAPTURE_SCREENSHOTS = process.env.CAPTURE_DOCS_SCREENSHOTS === '1';
const ASSETS_DIR = resolve(process.cwd(), '..', '..', 'docs', 'assets');

test.describe('EvalLoom Operational Dashboard — E2E Vertical Flow', () => {
  test('renders operational metrics, explores hierarchical span tree with redaction, and manages projects/keys', async ({
    page,
  }) => {
    if (CAPTURE_SCREENSHOTS) {
      mkdirSync(ASSETS_DIR, { recursive: true });
      await page.setViewportSize({ width: 1440, height: 900 });
    }

    // 1. Operational Overview backed by real Fastify 5 API
    await page.goto('/overview');

    await expect(page.getByText('API Connected')).toBeVisible();
    await expect(page.getByTestId('kpi-total-traces')).toHaveText('2');
    await expect(page.getByTestId('kpi-success-rate')).toHaveText('50.0%');

    const modelTable = page.getByTestId('model-metrics-table');
    await expect(modelTable).toContainText('llama3.2');
    await expect(modelTable).toContainText('LOCAL $0');
    await expect(modelTable).toContainText('gpt-4o-mini');

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: resolve(ASSETS_DIR, 'overview.png'), fullPage: true });
    }

    // 2. Traces list filtering and Hierarchical Span Explorer
    await page.getByTestId('nav-traces').click();
    await expect(page.getByTestId('traces-table')).toBeVisible();

    await page.getByTestId('trace-status-filter').selectOption('error');
    await expect(page.getByTestId('trace-row-demo-trace-error')).toBeVisible();
    await expect(page.getByTestId('trace-row-demo-trace-ok')).toHaveCount(0);

    await page.getByTestId('trace-status-filter').selectOption('');
    await page.getByTestId('trace-row-demo-trace-ok').click();

    await expect(page.getByTestId('trace-detail-panel')).toBeVisible();
    await expect(page.getByTestId('span-node-demo-root-1')).toBeVisible();
    await expect(page.getByTestId('span-node-demo-llm-ollama')).toBeVisible();
    await expect(page.getByTestId('span-node-demo-llm-openai')).toBeVisible();

    // Inspect OpenAI span and verify server-side redaction is visible in UI
    await page.getByTestId('span-node-demo-llm-openai').click();
    const inputPayload = page.getByTestId('span-input-payload');
    await expect(inputPayload).toContainText('[REDACTED]');
    await expect(inputPayload).not.toContainText('should-be-redacted');

    // Run Safe Replay on local Ollama and verify mutating side effects are blocked
    await page.getByTestId('run-replay-btn').click();
    const replayBox = page.getByTestId('replay-result-box');
    await expect(replayBox).toBeVisible();
    await expect(replayBox).toContainText('1 side effect(s) blocked');
    await expect(replayBox).toContainText('helpdesk.save_draft');

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({
        path: resolve(ASSETS_DIR, 'trace-explorer-replay.png'),
        fullPage: true,
      });
    }

    // 2.5. Evaluations & Regression Gate comparison (OpenAI baseline vs Ollama candidate)
    await page.getByTestId('nav-evaluations').click();
    await expect(page.getByTestId('evaluation-runs-table')).toContainText('baseline-gpt4o-mini-v1');
    await expect(page.getByTestId('evaluation-runs-table')).toContainText(
      'candidate-ollama-llama32'
    );
    await page
      .getByTestId('candidate-run-select')
      .selectOption({ label: 'candidate-ollama-llama32 — 75.0%' });
    await page.getByTestId('compare-runs-btn').click();
    await expect(page.getByTestId('regression-result-banner')).toContainText('REGRESSION DETECTED');
    await expect(page.getByTestId('evaluator-diff-table')).toContainText('category-match');

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({
        path: resolve(ASSETS_DIR, 'evaluations-regression.png'),
        fullPage: true,
      });
    }

    // 2.6. Cloud vs Local Experiments Workbench
    await page.getByTestId('nav-experiments').click();
    await expect(page.getByTestId('providers-strip')).toContainText('Ollama (Local)');
    await expect(page.getByTestId('experiment-matrix-card')).toContainText(
      'Cloud vs Local Triage Benchmark'
    );
    await expect(page.getByTestId('experiment-variants-table')).toContainText('LOCAL $0');

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({
        path: resolve(ASSETS_DIR, 'experiments-matrix.png'),
        fullPage: true,
      });
    }

    await page.getByTestId('experiment-name-input').fill('E2E Live Benchmark');
    await page.getByTestId('run-experiment-submit').click();
    await expect(page.getByTestId('experiment-matrix-card')).toContainText('E2E Live Benchmark');

    // 3. Projects & API Keys workflow
    await page.getByTestId('nav-settings').click();
    await page.getByTestId('project-name-input').fill('E2E Agent Lab');
    await expect(page.getByTestId('project-slug-input')).toHaveValue('e2e-agent-lab');
    await page.getByTestId('project-capture-mode').selectOption('metadata_only');
    await page.getByTestId('create-project-submit').click();

    await expect(page.getByTestId('project-selector')).toContainText('E2E Agent Lab');

    await page.getByTestId('api-key-name-input').fill('ci-smoke-key');
    await page.getByTestId('create-key-submit').click();

    await expect(page.getByTestId('created-api-key-banner')).toBeVisible();
    await expect(page.getByTestId('created-raw-key')).toContainText('evl_live_');

    // Revoke key and verify status flips to revoked
    const keysTable = page.getByTestId('api-keys-table');
    await expect(keysTable).toContainText('ci-smoke-key');
    await keysTable.getByRole('button', { name: 'Revoke' }).click();
    await expect(keysTable).toContainText('revoked');
  });
});
