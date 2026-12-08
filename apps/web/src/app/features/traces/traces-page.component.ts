import { Component, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import type { SpanTreeNode, TraceStatus } from '@evalloom/contracts';
import { DashboardStore } from '../../core/dashboard.store';
import {
  findFirstSpan,
  formatCostUsd,
  formatDurationMs,
  formatJson,
  formatTimestamp,
  formatTokens,
} from '../../core/formatters';
import { SpanTreeNodeComponent } from './span-tree-node.component';

@Component({
  selector: 'evl-traces-page',
  standalone: true,
  imports: [SpanTreeNodeComponent],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Execution Traces</h1>
        <p class="page-subtitle">
          Filter agent runs, inspect hierarchical span waterfalls, and audit redacted payloads.
        </p>
      </div>
      <button class="btn" type="button" (click)="store.refreshActiveProjectData()">Refresh</button>
    </div>

    @if (store.errorMessage(); as error) {
      <div class="alert-error" role="alert">{{ error }}</div>
    }

    <section class="card filter-bar">
      <div class="filter-field">
        <label for="trace-search">Search</label>
        <input
          id="trace-search"
          class="input"
          type="search"
          placeholder="Filter by name, trace ID, agent, or error..."
          [value]="store.traceFilters().search"
          (input)="onSearchInput($event)"
        />
      </div>

      <div class="filter-field narrow">
        <label for="status-filter">Status</label>
        <select
          id="status-filter"
          class="select"
          data-testid="trace-status-filter"
          [value]="store.traceFilters().status"
          (change)="onStatusChange($event)"
        >
          <option value="">All statuses</option>
          <option value="ok">OK</option>
          <option value="error">Error</option>
          <option value="running">Running</option>
        </select>
      </div>

      <div class="filter-field narrow">
        <label for="agent-filter">Agent</label>
        <select
          id="agent-filter"
          class="select"
          [value]="store.traceFilters().agentId"
          (change)="onAgentChange($event)"
        >
          <option value="">All agents</option>
          @for (agent of store.agents(); track agent.id) {
            <option [value]="agent.id">{{ agent.name }} ({{ agent.version }})</option>
          }
        </select>
      </div>
    </section>

    <div class="explorer-layout" [class.has-detail]="store.selectedTrace() !== null">
      <section class="card traces-list-card">
        <div class="list-meta">
          <span class="card-title">Executions ({{ store.tracesPage().total }})</span>
        </div>

        @if (store.filteredTraces().length === 0) {
          <div class="empty-state">No traces match the current filters.</div>
        } @else {
          <table class="data-table" data-testid="traces-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Trace</th>
                <th>Agent</th>
                <th>Spans</th>
                <th>Latency</th>
                <th>Tokens</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              @for (trace of store.filteredTraces(); track trace.id) {
                <tr
                  class="trace-row"
                  [class.active]="store.selectedTrace()?.id === trace.id"
                  [attr.data-testid]="'trace-row-' + trace.externalTraceId"
                  (click)="openTrace(trace.id)"
                >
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
                    <div class="trace-id mono">{{ trace.externalTraceId }}</div>
                  </td>
                  <td class="mono">{{ trace.agentName ?? '—' }}</td>
                  <td class="mono">{{ trace.spanCount }}</td>
                  <td class="mono">{{ formatDurationMs(trace.durationMs) }}</td>
                  <td class="mono">
                    {{ formatTokens(trace.totalInputTokens + trace.totalOutputTokens) }}
                  </td>
                  <td class="mono">{{ formatCostUsd(trace.estimatedCostUsd) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </section>

      @if (store.selectedTrace(); as detail) {
        <section class="card trace-detail-card" data-testid="trace-detail-panel">
          <div class="detail-header">
            <div>
              <div class="detail-title-row">
                <span
                  class="badge"
                  [class.badge-ok]="detail.status === 'ok'"
                  [class.badge-error]="detail.status === 'error'"
                  [class.badge-running]="detail.status === 'running'"
                >
                  {{ detail.status }}
                </span>
                <h2>{{ detail.name }}</h2>
              </div>
              <div class="detail-meta mono">
                <span>ID: {{ detail.externalTraceId }}</span>
                <span>&middot;</span>
                <span>{{ formatDurationMs(detail.durationMs) }}</span>
                <span>&middot;</span>
                <span>
                  {{ formatTokens(detail.totalInputTokens) }} in /
                  {{ formatTokens(detail.totalOutputTokens) }} out
                </span>
                <span>&middot;</span>
                <span>{{ formatCostUsd(detail.estimatedCostUsd) }}</span>
                <span>&middot;</span>
                <span>{{ formatTimestamp(detail.startedAt) }}</span>
              </div>
            </div>
            <button class="btn btn-sm" type="button" (click)="closeDetail()">Close</button>
          </div>

          <div class="detail-section">
            <h3 class="card-title">Span Hierarchy &amp; Waterfall ({{ detail.spans.length }})</h3>
            <div class="span-tree-container" data-testid="span-tree">
              @for (root of detail.spanTree; track root.externalSpanId) {
                <evl-span-tree-node
                  [node]="root"
                  [depth]="0"
                  [traceStartedAt]="detail.startedAt"
                  [traceDurationMs]="detail.durationMs"
                  [selectedSpanId]="selectedSpan()?.externalSpanId ?? null"
                  (selectSpan)="selectedSpan.set($event)"
                />
              }
            </div>
          </div>

          @if (selectedSpan(); as span) {
            <div class="detail-section inspector" data-testid="span-inspector">
              <div class="inspector-header">
                <span class="badge" [class]="'badge kind-' + span.kind">{{ span.kind }}</span>
                <strong>{{ span.name }}</strong>
                <span class="mono muted">{{ formatDurationMs(span.durationMs) }}</span>
                @if (span.provider) {
                  <span
                    class="badge"
                    [class.badge-local]="span.provider === 'ollama'"
                    [class.badge-neutral]="span.provider !== 'ollama'"
                  >
                    {{ span.provider }} / {{ span.model ?? 'n/a' }}
                  </span>
                }
                @if (span.sideEffectHint) {
                  <span class="badge badge-neutral">side-effect: {{ span.sideEffectHint }}</span>
                }
              </div>

              <div class="inspector-metrics mono">
                <span>Input: {{ formatTokens(span.inputTokens) }}</span>
                <span>Output: {{ formatTokens(span.outputTokens) }}</span>
                <span>Cached: {{ formatTokens(span.cachedInputTokens) }}</span>
                <span>Cost: {{ formatCostUsd(span.estimatedCostUsd) }}</span>
                @if (span.pricingVersion) {
                  <span>Pricing: {{ span.pricingVersion }}</span>
                }
              </div>

              @if (span.errorDetails; as err) {
                <div class="alert-error">
                  <strong>{{ err.name }}:</strong> {{ err.message }}
                  @if (err.retryable !== undefined) {
                    <span class="mono"> (retryable: {{ err.retryable }})</span>
                  }
                </div>
              }

              <div class="payload-grid">
                <div>
                  <h4 class="sub-label">Input Payload</h4>
                  @if (span.inputPayload !== null) {
                    <pre class="code-block" data-testid="span-input-payload">{{
                      formatJson(span.inputPayload)
                    }}</pre>
                  } @else {
                    <div class="not-captured">Not captured (empty or metadata_only mode)</div>
                  }
                </div>

                <div>
                  <h4 class="sub-label">Output Payload</h4>
                  @if (span.outputPayload !== null) {
                    <pre class="code-block" data-testid="span-output-payload">{{
                      formatJson(span.outputPayload)
                    }}</pre>
                  } @else {
                    <div class="not-captured">Not captured (empty or metadata_only mode)</div>
                  }
                </div>
              </div>

              <div>
                <h4 class="sub-label">OpenTelemetry &amp; Custom Attributes</h4>
                <pre class="code-block">{{ formatJson(span.attributes) }}</pre>
              </div>
            </div>
          }
        </section>
      }
    </div>
  `,
  styles: `
    .filter-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      margin-bottom: 16px;
    }

    .filter-field {
      flex: 1 1 260px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .filter-field.narrow {
      flex: 0 1 200px;
    }

    .filter-field label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      font-weight: 600;
    }

    .explorer-layout {
      display: grid;
      grid-template-columns: 1fr;
      gap: 16px;
      align-items: start;
    }

    .explorer-layout.has-detail {
      grid-template-columns: minmax(360px, 0.95fr) minmax(460px, 1.25fr);
    }

    @media (max-width: 1180px) {
      .explorer-layout.has-detail {
        grid-template-columns: 1fr;
      }
    }

    .trace-row {
      cursor: pointer;
    }

    .trace-row.active {
      background: var(--accent-soft);
    }

    .trace-name {
      font-weight: 600;
    }

    .trace-id {
      font-size: 11px;
      color: var(--text-muted);
    }

    .detail-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border-subtle);
      margin-bottom: 14px;
    }

    .detail-title-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .detail-title-row h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 700;
    }

    .detail-meta {
      margin-top: 6px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .detail-section {
      margin-top: 16px;
    }

    .span-tree-container {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .inspector {
      border-top: 1px solid var(--border-subtle);
      padding-top: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .inspector-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .inspector-metrics {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .payload-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }

    .sub-label {
      margin: 0 0 6px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }

    .not-captured {
      padding: 12px;
      border-radius: var(--radius-sm);
      border: 1px dashed var(--border-subtle);
      color: var(--text-muted);
      font-size: 12px;
    }

    .muted {
      color: var(--text-muted);
      font-size: 12px;
    }
  `,
})
export class TracesPageComponent {
  readonly store = inject(DashboardStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly selectedSpan = signal<SpanTreeNode | null>(null);

  readonly formatCostUsd = formatCostUsd;
  readonly formatDurationMs = formatDurationMs;
  readonly formatJson = formatJson;
  readonly formatTimestamp = formatTimestamp;
  readonly formatTokens = formatTokens;

  constructor() {
    effect(() => {
      const detail = this.store.selectedTrace();
      if (detail) {
        this.selectedSpan.set(findFirstSpan(detail.spanTree));
      } else {
        this.selectedSpan.set(null);
      }
    });

    effect(() => {
      const projectId = this.store.activeProjectId();
      const routeTraceId = this.route.snapshot.paramMap.get('traceId');
      if (projectId && routeTraceId && this.store.selectedTrace()?.id !== routeTraceId) {
        void this.store.loadTraceDetail(routeTraceId);
      }
    });
  }

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    void this.store.updateTraceFilters({ search: value });
  }

  onStatusChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as TraceStatus | '';
    void this.store.updateTraceFilters({ status: value });
  }

  onAgentChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    void this.store.updateTraceFilters({ agentId: value });
  }

  openTrace(traceId: string): void {
    void this.router.navigate(['/traces', traceId]);
    void this.store.loadTraceDetail(traceId);
  }

  closeDetail(): void {
    this.store.selectedTrace.set(null);
    void this.router.navigate(['/traces']);
  }
}
