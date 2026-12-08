import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DashboardStore } from '../../core/dashboard.store';
import {
  formatCostUsd,
  formatDurationMs,
  formatRate,
  formatTimestamp,
} from '../../core/formatters';

@Component({
  selector: 'evl-evaluations-page',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Evaluations &amp; Regression Gates</h1>
        <p class="page-subtitle">
          Manage versioned datasets, inspect deterministic evaluation runs, and compare candidates
          against baselines.
        </p>
      </div>
      <button class="btn" type="button" (click)="store.refreshActiveProjectData()">Refresh</button>
    </div>

    @if (store.errorMessage(); as error) {
      <div class="alert-error" role="alert">{{ error }}</div>
    }

    <section class="card compare-card" data-testid="regression-compare-card">
      <h2 class="card-title">Baseline vs Candidate Regression Gate</h2>
      @if (store.evaluationRuns().length < 2) {
        <div class="empty-state">
          Need at least 2 evaluation runs to compare a candidate against a baseline.
        </div>
      } @else {
        <div class="compare-controls">
          <label class="field">
            <span>Baseline Run</span>
            <select class="select" data-testid="baseline-run-select" [(ngModel)]="baselineRunId">
              @for (run of store.evaluationRuns(); track run.id) {
                <option [value]="run.id">
                  {{ run.name }}{{ run.isBaseline ? ' (BASELINE)' : '' }} —
                  {{ formatRate(run.passRate) }}
                </option>
              }
            </select>
          </label>

          <label class="field">
            <span>Candidate Run</span>
            <select class="select" data-testid="candidate-run-select" [(ngModel)]="candidateRunId">
              @for (run of store.evaluationRuns(); track run.id) {
                <option [value]="run.id">
                  {{ run.name }}{{ run.isBaseline ? ' (BASELINE)' : '' }} —
                  {{ formatRate(run.passRate) }}
                </option>
              }
            </select>
          </label>

          <button
            class="btn btn-primary compare-btn"
            type="button"
            data-testid="compare-runs-btn"
            [disabled]="!baselineRunId || !candidateRunId || baselineRunId === candidateRunId"
            (click)="runComparison()"
          >
            Compare Runs
          </button>
        </div>

        @if (store.regressionComparison(); as cmp) {
          <div
            class="compare-banner"
            [class.passed]="cmp.passed"
            [class.failed]="!cmp.passed"
            data-testid="regression-result-banner"
          >
            <span class="badge" [class.badge-ok]="cmp.passed" [class.badge-error]="!cmp.passed">
              {{ cmp.passed ? 'ALL GATES PASSED' : 'REGRESSION DETECTED' }}
            </span>
            <span>{{ cmp.summary }}</span>
          </div>

          <div class="checks-grid">
            @for (check of cmp.checks; track check.metric) {
              <div class="check-card" [class.check-fail]="!check.passed">
                <div class="check-head">
                  <span class="mono check-metric">{{ check.metric }}</span>
                  <span
                    class="badge"
                    [class.badge-ok]="check.passed"
                    [class.badge-error]="!check.passed"
                  >
                    {{ check.passed ? 'pass' : 'fail' }}
                  </span>
                </div>
                <div class="check-values mono">
                  <span>Base: {{ formatMetricValue(check.metric, check.baselineValue) }}</span>
                  <span>&rarr;</span>
                  <strong>{{ formatMetricValue(check.metric, check.candidateValue) }}</strong>
                </div>
                <div class="check-threshold">{{ check.thresholdDescription }}</div>
              </div>
            }
          </div>

          @if (cmp.byEvaluator.length > 0) {
            <table class="data-table" data-testid="evaluator-diff-table">
              <thead>
                <tr>
                  <th>Evaluator</th>
                  <th>Type</th>
                  <th>Baseline Pass Rate</th>
                  <th>Candidate Pass Rate</th>
                  <th>Delta</th>
                </tr>
              </thead>
              <tbody>
                @for (row of cmp.byEvaluator; track row.evaluatorName) {
                  <tr>
                    <td class="mono">{{ row.evaluatorName }}</td>
                    <td>
                      <span class="badge badge-neutral">{{ row.evaluatorType }}</span>
                    </td>
                    <td class="mono">{{ formatRate(row.baselinePassRate) }}</td>
                    <td class="mono">{{ formatRate(row.candidatePassRate) }}</td>
                    <td class="mono">
                      <span
                        class="badge"
                        [class.badge-ok]="row.delta >= 0"
                        [class.badge-error]="row.delta < 0"
                      >
                        {{ row.delta >= 0 ? '+' : '' }}{{ (row.delta * 100).toFixed(1) }}%
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        }
      }
    </section>

    <section class="card runs-card">
      <h2 class="card-title">Evaluation Runs ({{ store.evaluationRuns().length }})</h2>
      @if (store.evaluationRuns().length === 0) {
        <div class="empty-state">
          No evaluation runs recorded yet. Submit runs via
          <code>POST /v1/projects/:id/evaluations/runs</code>.
        </div>
      } @else {
        <table class="data-table" data-testid="evaluation-runs-table">
          <thead>
            <tr>
              <th>Run</th>
              <th>Dataset</th>
              <th>Model</th>
              <th>Pass Rate</th>
              <th>Avg Score</th>
              <th>Avg Latency</th>
              <th>Total Cost</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            @for (run of store.evaluationRuns(); track run.id) {
              <tr>
                <td>
                  <div class="run-name-cell">
                    <strong>{{ run.name }}</strong>
                    @if (run.isBaseline) {
                      <span class="badge badge-ok">baseline</span>
                    }
                  </div>
                  <div class="mono muted">{{ formatTimestamp(run.createdAt) }}</div>
                </td>
                <td class="mono">{{ run.datasetName }}</td>
                <td>
                  <div class="run-name-cell">
                    <span class="mono">{{ run.model ?? '—' }}</span>
                    @if (run.provider === 'ollama') {
                      <span class="badge badge-local">LOCAL $0</span>
                    } @else if (run.provider) {
                      <span class="badge badge-neutral">{{ run.provider }}</span>
                    }
                  </div>
                </td>
                <td>
                  <span
                    class="badge"
                    [class.badge-ok]="run.passRate >= 0.9"
                    [class.badge-warn]="run.passRate >= 0.6 && run.passRate < 0.9"
                    [class.badge-error]="run.passRate < 0.6"
                  >
                    {{ formatRate(run.passRate) }} ({{ run.passedEvaluations }}/{{
                      run.totalEvaluations
                    }})
                  </span>
                </td>
                <td class="mono">{{ (run.avgScore * 100).toFixed(1) }}%</td>
                <td class="mono">{{ formatDurationMs(run.avgDurationMs) }}</td>
                <td class="mono">{{ formatCostUsd(run.totalEstimatedCostUsd) }}</td>
                <td>
                  <div class="action-buttons">
                    <button
                      class="btn btn-sm"
                      type="button"
                      (click)="store.loadEvaluationRunDetail(run.id)"
                    >
                      Inspect
                    </button>
                    @if (!run.isBaseline) {
                      <button
                        class="btn btn-sm"
                        type="button"
                        (click)="store.markEvaluationBaseline(run.id)"
                      >
                        Set Baseline
                      </button>
                    }
                  </div>
                </td>
              </tr>
            }
          </tbody>
        </table>
      }

      @if (store.selectedEvaluationRun(); as detail) {
        <div class="run-detail" data-testid="evaluation-run-detail">
          <div class="detail-head">
            <h3 class="card-title">
              Run Results — {{ detail.name }} ({{ detail.results.length }} checks)
            </h3>
            <button
              class="btn btn-sm"
              type="button"
              (click)="store.selectedEvaluationRun.set(null)"
            >
              Close
            </button>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Evaluator</th>
                <th>Score</th>
                <th>Reason</th>
                <th>Latency</th>
              </tr>
            </thead>
            <tbody>
              @for (res of detail.results; track res.id) {
                <tr>
                  <td>
                    <span
                      class="badge"
                      [class.badge-ok]="res.passed"
                      [class.badge-error]="!res.passed"
                    >
                      {{ res.passed ? 'pass' : 'fail' }}
                    </span>
                  </td>
                  <td class="mono">{{ res.evaluatorName }}</td>
                  <td class="mono">{{ (res.score * 100).toFixed(0) }}%</td>
                  <td>{{ res.reason }}</td>
                  <td class="mono">{{ formatDurationMs(res.durationMs) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <div class="datasets-grid">
      <section class="card">
        <h2 class="card-title">Datasets ({{ store.datasets().length }})</h2>
        @if (store.datasets().length === 0) {
          <div class="empty-state">No datasets created yet.</div>
        } @else {
          <table class="data-table" data-testid="datasets-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Version</th>
                <th>Items</th>
                <th>Tags</th>
              </tr>
            </thead>
            <tbody>
              @for (ds of store.datasets(); track ds.id) {
                <tr>
                  <td>
                    <strong>{{ ds.name }}</strong>
                    @if (ds.description) {
                      <div class="muted">{{ ds.description }}</div>
                    }
                  </td>
                  <td class="mono">v{{ ds.version }}</td>
                  <td class="mono">{{ ds.itemCount }}</td>
                  <td>
                    <div class="tag-row">
                      @for (tag of ds.tags; track tag) {
                        <span class="badge badge-neutral">{{ tag }}</span>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </section>

      <section class="card">
        <h2 class="card-title">Create Dataset &amp; Import JSONL</h2>
        <form class="form-stack" (ngSubmit)="submitDataset()">
          <div class="two-col">
            <label class="field">
              <span>Dataset Name *</span>
              <input
                class="input"
                name="datasetName"
                required
                placeholder="e.g. billing-evals"
                [(ngModel)]="datasetName"
              />
            </label>
            <label class="field">
              <span>Version</span>
              <input class="input mono" name="datasetVersion" [(ngModel)]="datasetVersion" />
            </label>
          </div>

          <label class="field">
            <span>Optional Initial JSONL Items (one JSON object per line)</span>
            <textarea
              class="input mono"
              name="datasetJsonl"
              rows="3"
              placeholder='{"input":{"q":"Invoice error"},"expectedOutput":{"category":"billing"}}'
              [(ngModel)]="datasetJsonl"
            ></textarea>
          </label>

          <button
            class="btn btn-primary"
            type="submit"
            [disabled]="creatingDataset() || !datasetName.trim() || !store.activeProject()"
          >
            {{ creatingDataset() ? 'Creating...' : 'Create Dataset' }}
          </button>
        </form>
      </section>
    </div>
  `,
  styles: `
    .compare-card,
    .runs-card {
      margin-bottom: 18px;
    }

    .compare-controls {
      display: grid;
      grid-template-columns: 1fr 1fr auto;
      gap: 12px;
      align-items: end;
      margin-bottom: 14px;
    }

    @media (max-width: 900px) {
      .compare-controls {
        grid-template-columns: 1fr;
      }
    }

    .compare-btn {
      height: 36px;
    }

    .compare-banner {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 14px;
      border-radius: var(--radius-sm);
      margin-bottom: 14px;
      font-size: 13px;
    }

    .compare-banner.passed {
      background: var(--ok-soft);
      border: 1px solid rgba(16, 185, 129, 0.35);
      color: #a7f3d0;
    }

    .compare-banner.failed {
      background: var(--error-soft);
      border: 1px solid rgba(244, 63, 94, 0.35);
      color: #fecdd3;
    }

    .checks-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }

    .check-card {
      padding: 12px 14px;
      border-radius: var(--radius-sm);
      background: var(--bg-canvas);
      border: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .check-card.check-fail {
      border-color: rgba(244, 63, 94, 0.5);
    }

    .check-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .check-metric {
      font-size: 12px;
      text-transform: uppercase;
      color: var(--text-secondary);
    }

    .check-values {
      display: flex;
      gap: 6px;
      font-size: 13px;
    }

    .check-threshold {
      font-size: 11px;
      color: var(--text-muted);
    }

    .run-name-cell,
    .action-buttons,
    .tag-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .run-detail {
      margin-top: 18px;
      padding-top: 16px;
      border-top: 1px solid var(--border-subtle);
    }

    .detail-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }

    .datasets-grid {
      display: grid;
      grid-template-columns: minmax(380px, 1.3fr) minmax(320px, 1fr);
      gap: 16px;
      align-items: start;
    }

    @media (max-width: 1080px) {
      .datasets-grid {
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
      grid-template-columns: 1fr 120px;
      gap: 10px;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .muted {
      color: var(--text-muted);
      font-size: 12px;
    }
  `,
})
export class EvaluationsPageComponent {
  readonly store = inject(DashboardStore);
  readonly creatingDataset = signal(false);

  readonly formatCostUsd = formatCostUsd;
  readonly formatDurationMs = formatDurationMs;
  readonly formatRate = formatRate;
  readonly formatTimestamp = formatTimestamp;

  baselineRunId = '';
  candidateRunId = '';

  datasetName = '';
  datasetVersion = '1.0.0';
  datasetJsonl = '';

  constructor() {
    effect(() => {
      const runs = this.store.evaluationRuns();
      if (runs.length >= 2) {
        const baseline = runs.find((r) => r.isBaseline) ?? runs[runs.length - 1]!;
        const candidate = runs.find((r) => r.id !== baseline.id) ?? runs[0]!;
        if (!this.baselineRunId || !runs.some((r) => r.id === this.baselineRunId)) {
          this.baselineRunId = baseline.id;
        }
        if (!this.candidateRunId || !runs.some((r) => r.id === this.candidateRunId)) {
          this.candidateRunId = candidate.id;
        }
      }
    });
  }

  runComparison(): void {
    if (this.baselineRunId && this.candidateRunId && this.baselineRunId !== this.candidateRunId) {
      void this.store.compareEvaluationRuns(this.baselineRunId, this.candidateRunId);
    }
  }

  formatMetricValue(metric: string, value: number): string {
    switch (metric) {
      case 'pass_rate':
      case 'avg_score':
        return formatRate(value);
      case 'latency':
        return formatDurationMs(value);
      case 'cost':
        return formatCostUsd(value);
      default:
        return String(value);
    }
  }

  async submitDataset(): Promise<void> {
    if (!this.datasetName.trim()) {
      return;
    }
    this.creatingDataset.set(true);
    try {
      const created = await this.store.createDataset({
        name: this.datasetName.trim(),
        version: this.datasetVersion.trim() || '1.0.0',
        tags: [],
        metadata: {},
      });
      if (created && this.datasetJsonl.trim()) {
        await this.store.importJsonlItems(created.id, this.datasetJsonl.trim());
      }
      if (created) {
        this.datasetName = '';
        this.datasetJsonl = '';
      }
    } finally {
      this.creatingDataset.set(false);
    }
  }
}
