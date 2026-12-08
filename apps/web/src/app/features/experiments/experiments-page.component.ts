import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { ProviderKind } from '@evalloom/contracts';
import { DashboardStore } from '../../core/dashboard.store';
import {
  formatCostUsd,
  formatDurationMs,
  formatRate,
  formatTimestamp,
  formatTokens,
} from '../../core/formatters';

@Component({
  selector: 'evl-experiments-page',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Cloud vs Local Experiments</h1>
        <p class="page-subtitle">
          Benchmark prompts and models across OpenAI, Anthropic, Gemini, DeepSeek, and local Ollama
          on versioned datasets.
        </p>
      </div>
      <button class="btn" type="button" (click)="store.refreshActiveProjectData()">Refresh</button>
    </div>

    @if (store.errorMessage(); as error) {
      <div class="alert-error" role="alert">{{ error }}</div>
    }

    <section class="providers-strip" data-testid="providers-strip">
      @for (p of store.providers(); track p.provider) {
        <div class="provider-pill">
          <div class="provider-head">
            <strong>{{ p.label }}</strong>
            @if (p.isLocal) {
              <span class="badge badge-local">LOCAL $0</span>
            } @else if (p.configured) {
              <span class="badge badge-ok">configured</span>
            } @else {
              <span class="badge badge-neutral">env key needed</span>
            }
          </div>
          <div class="mono muted">{{ p.suggestedModels.join(', ') }}</div>
        </div>
      }
    </section>

    <div class="workbench-grid">
      <section class="card">
        <h2 class="card-title">Run New Comparison Experiment</h2>
        @if (store.datasets().length === 0) {
          <div class="empty-state">Create a dataset with items first in the Evaluations tab.</div>
        } @else {
          <form
            class="form-stack"
            (ngSubmit)="submitExperiment()"
            data-testid="run-experiment-form"
          >
            <div class="two-col">
              <label class="field">
                <span>Experiment Name *</span>
                <input
                  class="input"
                  name="expName"
                  required
                  data-testid="experiment-name-input"
                  placeholder="e.g. Prompt v2 Cloud vs Ollama"
                  [(ngModel)]="experimentName"
                />
              </label>

              <label class="field">
                <span>Dataset *</span>
                <select class="select" name="datasetId" [(ngModel)]="datasetId">
                  @for (ds of store.datasets(); track ds.id) {
                    <option [value]="ds.id">
                      {{ ds.name }} v{{ ds.version }} ({{ ds.itemCount }} items)
                    </option>
                  }
                </select>
              </label>
            </div>

            <div class="variants-box">
              <div class="variant-row">
                <span class="badge badge-neutral">Variant A</span>
                <select class="select" name="providerA" [(ngModel)]="providerA">
                  <option value="openai">openai</option>
                  <option value="anthropic">anthropic</option>
                  <option value="gemini">gemini</option>
                  <option value="deepseek">deepseek</option>
                  <option value="ollama">ollama (local)</option>
                </select>
                <input class="input mono" name="modelA" [(ngModel)]="modelA" />
              </div>

              <div class="variant-row">
                <span class="badge badge-local">Variant B</span>
                <select class="select" name="providerB" [(ngModel)]="providerB">
                  <option value="ollama">ollama (local)</option>
                  <option value="openai">openai</option>
                  <option value="anthropic">anthropic</option>
                  <option value="gemini">gemini</option>
                  <option value="deepseek">deepseek</option>
                </select>
                <input class="input mono" name="modelB" [(ngModel)]="modelB" />
              </div>
            </div>

            <label class="field">
              <span>System Prompt</span>
              <input class="input" name="systemPrompt" [(ngModel)]="systemPrompt" />
            </label>

            <button
              class="btn btn-primary"
              type="submit"
              data-testid="run-experiment-submit"
              [disabled]="running() || !experimentName.trim() || !datasetId"
            >
              {{ running() ? 'Running Experiment...' : 'Run Experiment' }}
            </button>
          </form>
        }
      </section>

      <section class="card">
        <h2 class="card-title">Experiments History ({{ store.experiments().length }})</h2>
        @if (store.experiments().length === 0) {
          <div class="empty-state">No experiments executed yet.</div>
        } @else {
          <table class="data-table" data-testid="experiments-table">
            <thead>
              <tr>
                <th>Experiment</th>
                <th>Dataset</th>
                <th>Best Quality</th>
                <th>Lowest Cost</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (exp of store.experiments(); track exp.id) {
                <tr
                  class="clickable-row"
                  [class.active]="store.selectedExperiment()?.id === exp.id"
                  (click)="store.loadExperimentDetail(exp.id)"
                >
                  <td>
                    <strong>{{ exp.name }}</strong>
                    <div class="mono muted">{{ formatTimestamp(exp.createdAt) }}</div>
                  </td>
                  <td class="mono">{{ exp.datasetName }}</td>
                  <td class="mono">{{ exp.highlights.bestQualityVariant ?? '—' }}</td>
                  <td class="mono">{{ exp.highlights.lowestCostVariant ?? '—' }}</td>
                  <td>
                    <button
                      class="btn btn-sm"
                      type="button"
                      (click)="store.loadExperimentDetail(exp.id); $event.stopPropagation()"
                    >
                      Matrix
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </section>
    </div>

    @if (store.selectedExperiment(); as detail) {
      <section class="card matrix-card" data-testid="experiment-matrix-card">
        <div class="matrix-header">
          <div>
            <h2 class="card-title">Comparison Matrix — {{ detail.name }}</h2>
            @if (detail.description) {
              <p class="muted">{{ detail.description }}</p>
            }
          </div>
          <div class="highlights-row">
            @if (detail.highlights.bestQualityVariant) {
              <span class="badge badge-ok">
                Best Quality: {{ detail.highlights.bestQualityVariant }}
              </span>
            }
            @if (detail.highlights.fastestVariant) {
              <span class="badge badge-neutral">
                Fastest: {{ detail.highlights.fastestVariant }}
              </span>
            }
            @if (detail.highlights.lowestCostVariant) {
              <span class="badge badge-local">
                Lowest Cost: {{ detail.highlights.lowestCostVariant }}
              </span>
            }
          </div>
        </div>

        <table class="data-table" data-testid="experiment-variants-table">
          <thead>
            <tr>
              <th>Variant</th>
              <th>Provider / Model</th>
              <th>Pass Rate</th>
              <th>Avg Score</th>
              <th>Avg Latency</th>
              <th>Tokens (In / Out)</th>
              <th>Total Cost</th>
              <th>Errors</th>
            </tr>
          </thead>
          <tbody>
            @for (v of detail.variants; track v.id) {
              <tr>
                <td>
                  <strong>{{ v.variantName }}</strong>
                </td>
                <td>
                  <div class="inline-badges">
                    <span class="mono">{{ v.model }}</span>
                    <span
                      class="badge"
                      [class.badge-local]="v.provider === 'ollama'"
                      [class.badge-neutral]="v.provider !== 'ollama'"
                    >
                      {{ v.provider }}
                    </span>
                  </div>
                </td>
                <td>
                  <span
                    class="badge"
                    [class.badge-ok]="v.passRate >= 0.9"
                    [class.badge-warn]="v.passRate >= 0.6 && v.passRate < 0.9"
                    [class.badge-error]="v.passRate < 0.6"
                  >
                    {{ formatRate(v.passRate) }}
                  </span>
                </td>
                <td class="mono">{{ (v.avgScore * 100).toFixed(1) }}%</td>
                <td class="mono">{{ formatDurationMs(v.avgDurationMs) }}</td>
                <td class="mono">
                  {{ formatTokens(v.totalInputTokens) }} / {{ formatTokens(v.totalOutputTokens) }}
                </td>
                <td class="mono">
                  @if (v.provider === 'ollama' && v.totalEstimatedCostUsd === 0) {
                    <span class="badge badge-local">LOCAL $0</span>
                  } @else {
                    {{ formatCostUsd(v.totalEstimatedCostUsd) }}
                  }
                </td>
                <td class="mono">{{ v.errorCount }}</td>
              </tr>
            }
          </tbody>
        </table>
      </section>
    }
  `,
  styles: `
    .providers-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
      gap: 10px;
      margin-bottom: 18px;
    }

    .provider-pill {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .provider-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 13px;
    }

    .workbench-grid {
      display: grid;
      grid-template-columns: minmax(380px, 1.15fr) minmax(380px, 1fr);
      gap: 16px;
      margin-bottom: 18px;
      align-items: start;
    }

    @media (max-width: 1100px) {
      .workbench-grid {
        grid-template-columns: 1fr;
      }
    }

    .form-stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .variants-box {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px;
      border-radius: var(--radius-sm);
      background: var(--bg-canvas);
      border: 1px solid var(--border-subtle);
    }

    .variant-row {
      display: grid;
      grid-template-columns: 88px 150px 1fr;
      gap: 8px;
      align-items: center;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .clickable-row {
      cursor: pointer;
    }

    .clickable-row.active {
      background: var(--accent-soft);
    }

    .matrix-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 12px;
    }

    .highlights-row,
    .inline-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }

    .muted {
      color: var(--text-muted);
      font-size: 12px;
      margin: 0;
    }
  `,
})
export class ExperimentsPageComponent {
  readonly store = inject(DashboardStore);
  readonly running = signal(false);

  readonly formatCostUsd = formatCostUsd;
  readonly formatDurationMs = formatDurationMs;
  readonly formatRate = formatRate;
  readonly formatTimestamp = formatTimestamp;
  readonly formatTokens = formatTokens;

  experimentName = 'Cloud vs Local Quick Benchmark';
  datasetId = '';
  providerA: ProviderKind = 'openai';
  modelA = 'gpt-4o-mini';
  providerB: ProviderKind = 'ollama';
  modelB = 'qwen2.5:7b';
  systemPrompt = 'Classify support tickets into JSON {category, priority}.';

  constructor() {
    effect(() => {
      const datasets = this.store.datasets();
      if (
        datasets.length > 0 &&
        (!this.datasetId || !datasets.some((d) => d.id === this.datasetId))
      ) {
        this.datasetId = datasets[0]!.id;
      }
    });

    effect(() => {
      const exps = this.store.experiments();
      if (exps.length > 0 && !this.store.selectedExperiment()) {
        void this.store.loadExperimentDetail(exps[0]!.id);
      }
    });
  }

  async submitExperiment(): Promise<void> {
    if (!this.experimentName.trim() || !this.datasetId) {
      return;
    }
    this.running.set(true);
    try {
      await this.store.runExperiment({
        name: this.experimentName.trim(),
        datasetId: this.datasetId,
        markFirstAsBaseline: false,
        evaluators: [
          {
            type: 'exact_match',
            name: 'category-match',
            fieldPath: 'category',
            caseSensitive: false,
            trim: true,
          },
          {
            type: 'json_schema',
            name: 'valid-json',
            requiredFields: ['category', 'priority'],
            fieldTypes: { category: 'string', priority: 'string' },
          },
          {
            type: 'latency_threshold',
            name: 'sla-latency',
            maxDurationMs: 1200,
          },
        ],
        variants: [
          {
            name: `${this.providerA}-${this.modelA}`,
            provider: this.providerA,
            model: this.modelA.trim() || 'gpt-4o-mini',
            systemPrompt: this.systemPrompt,
            promptTemplate: '{{input}}',
            temperature: 0.1,
            maxTokens: 256,
          },
          {
            name: `${this.providerB}-${this.modelB}`,
            provider: this.providerB,
            model: this.modelB.trim() || 'llama3.2',
            systemPrompt: this.systemPrompt,
            promptTemplate: '{{input}}',
            temperature: 0.1,
            maxTokens: 256,
          },
        ],
        metadata: {},
      });
    } finally {
      this.running.set(false);
    }
  }
}
