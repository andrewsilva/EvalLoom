import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DashboardStore } from '../../core/dashboard.store';
import {
  formatCostUsd,
  formatDurationMs,
  formatRate,
  formatTimestamp,
  formatTokens,
} from '../../core/formatters';

@Component({
  selector: 'evl-overview-page',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Operational Overview</h1>
        <p class="page-subtitle">
          @if (store.activeProject(); as project) {
            Live latency, token usage, cost, and tool reliability for
            <strong>{{ project.name }}</strong>
          } @else {
            Create or select a project to inspect agent telemetry.
          }
        </p>
      </div>
      <div class="header-actions">
        <button class="btn" type="button" (click)="store.refreshActiveProjectData()">
          Refresh
        </button>
        <a class="btn btn-primary" routerLink="/traces">Explore Traces</a>
      </div>
    </div>

    @if (store.errorMessage(); as error) {
      <div class="alert-error" role="alert">{{ error }}</div>
    }

    @if (!store.activeProject()) {
      <div class="card empty-state">
        <p>No project selected yet.</p>
        <a class="btn btn-primary" routerLink="/settings">Create First Project</a>
      </div>
    } @else if (store.metrics(); as m) {
      <section class="kpi-grid" data-testid="kpi-grid">
        <article class="card kpi-card">
          <span class="kpi-label">Total Executions</span>
          <strong class="kpi-value" data-testid="kpi-total-traces">{{ m.totalTraces }}</strong>
          <span class="kpi-meta">{{ m.okTraces }} ok &middot; {{ m.errorTraces }} errors</span>
        </article>

        <article class="card kpi-card">
          <span class="kpi-label">Success Rate</span>
          <strong class="kpi-value" data-testid="kpi-success-rate">
            {{ formatRate(m.successRate) }}
          </strong>
          <div class="progress-track">
            <div class="progress-fill" [style.width.%]="m.successRate * 100"></div>
          </div>
        </article>

        <article class="card kpi-card">
          <span class="kpi-label">Latency (P50 / P95 / P99)</span>
          <strong class="kpi-value mono" data-testid="kpi-latency">
            {{ formatDurationMs(m.p50DurationMs) }}
          </strong>
          <span class="kpi-meta mono">
            P95 {{ formatDurationMs(m.p95DurationMs) }} &middot; P99
            {{ formatDurationMs(m.p99DurationMs) }}
          </span>
        </article>

        <article class="card kpi-card">
          <span class="kpi-label">Token Consumption</span>
          <strong class="kpi-value mono">
            {{ formatTokens(m.totalInputTokens + m.totalOutputTokens) }}
          </strong>
          <span class="kpi-meta mono">
            {{ formatTokens(m.totalInputTokens) }} in / {{ formatTokens(m.totalOutputTokens) }} out
          </span>
        </article>

        <article class="card kpi-card">
          <span class="kpi-label">Estimated Cost (USD)</span>
          <strong class="kpi-value mono" data-testid="kpi-cost">
            {{ formatCostUsd(m.totalEstimatedCostUsd) }}
          </strong>
          <span class="kpi-meta">Versioned pricing (Ollama = $0)</span>
        </article>

        <article class="card kpi-card">
          <span class="kpi-label">Tool Call Reliability</span>
          <strong class="kpi-value">{{ formatRate(m.toolSuccessRate) }}</strong>
          <span class="kpi-meta">{{ m.toolSpanCount }} tool spans observed</span>
        </article>
      </section>

      <section class="split-grid">
        <div class="card">
          <h2 class="card-title">Performance by Model</h2>
          @if (m.byModel.length === 0) {
            <div class="empty-state">No LLM spans captured yet.</div>
          } @else {
            <table class="data-table" data-testid="model-metrics-table">
              <thead>
                <tr>
                  <th>Provider / Model</th>
                  <th>Spans</th>
                  <th>Avg Latency</th>
                  <th>Tokens (In / Out)</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                @for (row of m.byModel; track row.provider + ':' + row.model) {
                  <tr>
                    <td>
                      <div class="model-cell">
                        <span class="mono">{{ row.model }}</span>
                        <span
                          class="badge"
                          [class.badge-local]="row.provider === 'ollama'"
                          [class.badge-neutral]="row.provider !== 'ollama'"
                        >
                          {{ row.provider }}
                        </span>
                      </div>
                    </td>
                    <td class="mono">
                      {{ row.spanCount }}
                      @if (row.errorCount > 0) {
                        <span class="text-error">({{ row.errorCount }} err)</span>
                      }
                    </td>
                    <td class="mono">{{ formatDurationMs(row.avgDurationMs) }}</td>
                    <td class="mono">
                      {{ formatTokens(row.inputTokens) }} / {{ formatTokens(row.outputTokens) }}
                    </td>
                    <td class="mono">
                      @if (row.provider === 'ollama' && row.estimatedCostUsd === 0) {
                        <span class="badge badge-local">LOCAL $0</span>
                      } @else {
                        {{ formatCostUsd(row.estimatedCostUsd) }}
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>

        <div class="card">
          <h2 class="card-title">Performance by Agent</h2>
          @if (m.byAgent.length === 0) {
            <div class="empty-state">No agent traces captured yet.</div>
          } @else {
            <table class="data-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Traces</th>
                  <th>Success</th>
                  <th>Avg Latency</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                @for (row of m.byAgent; track row.agentName) {
                  <tr>
                    <td class="mono">{{ row.agentName }}</td>
                    <td class="mono">{{ row.traceCount }}</td>
                    <td>
                      <span
                        class="badge"
                        [class.badge-ok]="row.errorCount === 0"
                        [class.badge-error]="row.errorCount > 0"
                      >
                        {{ formatRate(row.successRate) }}
                      </span>
                    </td>
                    <td class="mono">{{ formatDurationMs(row.avgDurationMs) }}</td>
                    <td class="mono">{{ formatCostUsd(row.estimatedCostUsd) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      </section>

      <section class="card recent-section">
        <div class="section-header">
          <h2 class="card-title">Recent Executions</h2>
          <a class="link-subtle" routerLink="/traces">View all &rarr;</a>
        </div>
        @if (store.tracesPage().items.length === 0) {
          <div class="empty-state">
            No traces ingested yet. Instrument an agent with <code>&#64;evalloom/sdk</code> or run
            <code>examples/basic-agent</code>.
          </div>
        } @else {
          <table class="data-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Execution</th>
                <th>Agent</th>
                <th>Spans</th>
                <th>Latency</th>
                <th>Cost</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              @for (trace of store.tracesPage().items.slice(0, 6); track trace.id) {
                <tr class="clickable-row" [routerLink]="['/traces', trace.id]">
                  <td>
                    <span
                      class="badge"
                      [class.badge-ok]="trace.status === 'ok'"
                      [class.badge-error]="trace.status === 'error'"
                      [class.badge-running]="trace.status === 'running'"
                    >
                      {{ trace.status }}
                    </span>
                  </td>
                  <td>
                    <div class="trace-name">{{ trace.name }}</div>
                    @if (trace.errorMessage) {
                      <div class="trace-err">{{ trace.errorMessage }}</div>
                    }
                  </td>
                  <td class="mono">{{ trace.agentName ?? 'unassigned' }}</td>
                  <td class="mono">{{ trace.spanCount }}</td>
                  <td class="mono">{{ formatDurationMs(trace.durationMs) }}</td>
                  <td class="mono">{{ formatCostUsd(trace.estimatedCostUsd) }}</td>
                  <td class="mono text-muted">{{ formatTimestamp(trace.startedAt) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </section>
    }
  `,
  styles: `
    .header-actions {
      display: flex;
      gap: 10px;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 14px;
      margin-bottom: 18px;
    }

    .kpi-card {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .kpi-label {
      font-size: 12px;
      color: var(--text-secondary);
      font-weight: 500;
    }

    .kpi-value {
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .kpi-meta {
      font-size: 12px;
      color: var(--text-muted);
    }

    .progress-track {
      height: 6px;
      border-radius: 999px;
      background: var(--bg-canvas);
      overflow: hidden;
      margin-top: 4px;
    }

    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, var(--ok), var(--cyan));
      border-radius: 999px;
    }

    .split-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
      gap: 16px;
      margin-bottom: 18px;
    }

    .model-cell {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .text-error {
      color: #fb7185;
      font-size: 12px;
    }

    .text-muted {
      color: var(--text-muted);
      font-size: 12px;
    }

    .section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }

    .link-subtle {
      font-size: 12px;
      color: var(--accent);
      font-weight: 500;
    }

    .clickable-row {
      cursor: pointer;
    }

    .trace-name {
      font-weight: 600;
    }

    .trace-err {
      font-size: 12px;
      color: #fda4af;
      max-width: 340px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class OverviewPageComponent {
  readonly store = inject(DashboardStore);

  readonly formatCostUsd = formatCostUsd;
  readonly formatDurationMs = formatDurationMs;
  readonly formatRate = formatRate;
  readonly formatTimestamp = formatTimestamp;
  readonly formatTokens = formatTokens;
}
