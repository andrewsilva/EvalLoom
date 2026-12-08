import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { ProviderKind, SpanTreeNode, TraceStatus } from '@evalloom/contracts';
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
  imports: [FormsModule, SpanTreeNodeComponent],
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

          <div class="detail-section replay-box" data-testid="safe-replay-panel">
            <div class="replay-header">
              <h3 class="card-title">Safe Replay (Simulated Tool Fixtures)</h3>
              <span class="badge badge-local">Zero Side Effects</span>
            </div>

            <div class="replay-controls">
              <select
                class="select"
                data-testid="replay-provider-select"
                [ngModel]="replayProvider()"
                (ngModelChange)="replayProvider.set($event)"
              >
                <option value="ollama">ollama (local $0)</option>
                <option value="openai">openai</option>
                <option value="anthropic">anthropic</option>
                <option value="gemini">gemini</option>
                <option value="deepseek">deepseek</option>
              </select>

              <input
                class="input mono"
                data-testid="replay-model-input"
                placeholder="Model (e.g. llama3.2)"
                [ngModel]="replayModel()"
                (ngModelChange)="replayModel.set($event)"
              />

              <button
                class="btn btn-primary"
                type="button"
                data-testid="run-replay-btn"
                [disabled]="store.replayingTrace() || !replayModel().trim()"
                (click)="triggerSafeReplay()"
              >
                {{ store.replayingTrace() ? 'Replaying...' : 'Run Safe Replay' }}
              </button>
            </div>

            @if (store.replayResult(); as replay) {
              <div class="replay-result" data-testid="replay-result-box">
                <div class="replay-summary">
                  <span class="badge badge-ok">
                    {{ replay.sideEffectsBlocked }} side effect(s) blocked
                  </span>
                  <span>{{ replay.summary }}</span>
                </div>

                <div class="inspector-metrics mono">
                  <span>
                    Latency: {{ formatDurationMs(replay.originalDurationMs) }} &rarr;
                    {{ formatDurationMs(replay.replayDurationMs) }}
                  </span>
                  <span>
                    Cost: {{ formatCostUsd(replay.originalCostUsd) }} &rarr;
                    {{ formatCostUsd(replay.replayCostUsd) }}
                  </span>
                </div>

                @if (replay.simulatedTools.length > 0) {
                  <div>
                    <h4 class="sub-label">
                      Simulated Tool Fixtures ({{ replay.simulatedTools.length }})
                    </h4>
                    <div class="fixture-list">
                      @for (tool of replay.simulatedTools; track tool.externalSpanId) {
                        <div class="fixture-item">
                          <span class="badge kind-tool">SIMULATED</span>
                          <strong class="mono">{{ tool.toolName }}</strong>
                          @if (tool.sideEffectHint) {
                            <span
                              class="badge"
                              [class.badge-warn]="
                                tool.sideEffectHint === 'mutating' ||
                                tool.sideEffectHint === 'external'
                              "
                              [class.badge-neutral]="
                                tool.sideEffectHint !== 'mutating' &&
                                tool.sideEffectHint !== 'external'
                              "
                            >
                              {{ tool.sideEffectHint }}
                            </span>
                          }
                          <span class="muted">{{ tool.stubbedReason }}</span>
                        </div>
                      }
                    </div>
                  </div>
                }

                @for (step of replay.llmSteps; track step.originalSpanId) {
                  <div class="replay-step">
                    <div class="inspector-header">
                      <span class="badge kind-llm">{{ step.spanName }}</span>
                      <span class="mono muted">
                        {{ step.originalModel ?? 'n/a' }} &rarr; {{ step.replayProvider }}/{{
                          step.replayModel
                        }}
                      </span>
                      <span
                        class="badge"
                        [class.badge-warn]="step.outputChanged"
                        [class.badge-ok]="!step.outputChanged"
                      >
                        {{ step.outputChanged ? 'output changed' : 'output matched' }}
                      </span>
                    </div>
                    <div class="payload-grid">
                      <div>
                        <h4 class="sub-label">Original Output</h4>
                        <pre class="code-block">{{ formatJson(step.originalOutput) }}</pre>
                      </div>
                      <div>
                        <h4 class="sub-label">Replay Output</h4>
                        <pre class="code-block">{{ formatJson(step.replayOutput) }}</pre>
                      </div>
                    </div>
                  </div>
                }
              </div>
            }
          </div>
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

    .replay-box {
      border-top: 1px solid var(--border-subtle);
      padding-top: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .replay-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .replay-controls {
      display: grid;
      grid-template-columns: 170px 1fr auto;
      gap: 10px;
      align-items: center;
    }

    .replay-result {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 12px;
      border-radius: var(--radius-sm);
      background: var(--bg-canvas);
      border: 1px solid var(--border-subtle);
    }

    .replay-summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 13px;
    }

    .fixture-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .fixture-item {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 12px;
    }

    .replay-step {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
    }
  `,
})
export class TracesPageComponent {
  readonly store = inject(DashboardStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly selectedSpan = signal<SpanTreeNode | null>(null);
  readonly replayProvider = signal<ProviderKind>('ollama');
  readonly replayModel = signal<string>('llama3.2');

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
    this.store.replayResult.set(null);
    void this.router.navigate(['/traces']);
  }

  triggerSafeReplay(): void {
    if (!this.replayModel().trim()) {
      return;
    }
    void this.store.replaySelectedTrace({
      provider: this.replayProvider(),
      model: this.replayModel().trim(),
      temperature: 0.1,
      maxTokens: 512,
      mode: 'simulated_tools',
    });
  }
}
