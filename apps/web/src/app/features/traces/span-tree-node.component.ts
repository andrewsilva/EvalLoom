import { Component, input, output } from '@angular/core';
import type { SpanTreeNode } from '@evalloom/contracts';
import {
  computeWaterfallBounds,
  formatCostUsd,
  formatDurationMs,
  formatTokens,
} from '../../core/formatters';

@Component({
  selector: 'evl-span-tree-node',
  standalone: true,
  imports: [SpanTreeNodeComponent],
  template: `
    <div
      class="span-row"
      [class.selected]="selectedSpanId() === node().externalSpanId"
      [class.is-error]="node().status === 'error'"
      [attr.data-testid]="'span-node-' + node().externalSpanId"
      (click)="selectSpan.emit(node())"
    >
      <div class="span-info" [style.padding-left.px]="depth() * 18 + 8">
        @if (depth() > 0) {
          <span class="tree-connector" aria-hidden="true">└</span>
        }
        <span class="badge" [class]="'badge kind-' + node().kind">{{ node().kind }}</span>
        <span class="span-name">{{ node().name }}</span>
        @if (node().model) {
          <span class="span-model mono">{{ node().model }}</span>
        }
        @if (node().retryCount > 0) {
          <span class="badge badge-warn">retry ×{{ node().retryCount }}</span>
        }
      </div>

      <div class="span-timeline">
        <div class="timeline-track">
          <div
            class="timeline-bar"
            [class]="'timeline-bar bar-' + node().kind"
            [class.bar-error]="node().status === 'error'"
            [style.left.%]="bounds().offsetPct"
            [style.width.%]="bounds().widthPct"
          ></div>
        </div>
      </div>

      <div class="span-metrics mono">
        <span>{{ formatDurationMs(node().durationMs) }}</span>
        @if (node().inputTokens + node().outputTokens > 0) {
          <span class="muted">{{ formatTokens(node().inputTokens + node().outputTokens) }}t</span>
        }
        @if (node().provider === 'ollama' && node().estimatedCostUsd === 0) {
          <span class="local-tag">$0</span>
        } @else if (node().estimatedCostUsd > 0) {
          <span class="muted">{{ formatCostUsd(node().estimatedCostUsd) }}</span>
        }
      </div>
    </div>

    @for (child of node().children; track child.externalSpanId) {
      <evl-span-tree-node
        [node]="child"
        [depth]="depth() + 1"
        [traceStartedAt]="traceStartedAt()"
        [traceDurationMs]="traceDurationMs()"
        [selectedSpanId]="selectedSpanId()"
        (selectSpan)="selectSpan.emit($event)"
      />
    }
  `,
  styles: `
    .span-row {
      display: grid;
      grid-template-columns: minmax(220px, 1.4fr) minmax(130px, 1fr) minmax(130px, auto);
      align-items: center;
      gap: 10px;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      cursor: pointer;
      border: 1px solid transparent;
      transition:
        background 110ms ease,
        border-color 110ms ease;
    }

    .span-row:hover {
      background: var(--bg-hover);
    }

    .span-row.selected {
      background: var(--accent-soft);
      border-color: rgba(99, 102, 241, 0.55);
    }

    .span-row.is-error {
      border-left: 3px solid var(--error);
    }

    .span-info {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }

    .tree-connector {
      color: var(--text-muted);
      font-size: 12px;
      flex-shrink: 0;
    }

    .span-name {
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .span-model {
      font-size: 11px;
      color: var(--text-muted);
      white-space: nowrap;
    }

    .span-timeline {
      padding: 0 4px;
    }

    .timeline-track {
      position: relative;
      height: 8px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.85);
      overflow: hidden;
    }

    .timeline-bar {
      position: absolute;
      top: 0;
      bottom: 0;
      border-radius: 999px;
      background: var(--accent);
    }

    .bar-agent {
      background: var(--kind-agent);
    }
    .bar-llm {
      background: var(--kind-llm);
    }
    .bar-tool {
      background: var(--kind-tool);
    }
    .bar-chain {
      background: var(--kind-chain);
    }
    .bar-custom {
      background: var(--kind-custom);
    }
    .bar-error {
      background: var(--error);
    }

    .span-metrics {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      font-size: 12px;
      white-space: nowrap;
    }

    .muted {
      color: var(--text-muted);
    }

    .local-tag {
      color: var(--cyan);
      font-weight: 600;
    }
  `,
})
export class SpanTreeNodeComponent {
  readonly node = input.required<SpanTreeNode>();
  readonly depth = input<number>(0);
  readonly traceStartedAt = input.required<string>();
  readonly traceDurationMs = input.required<number>();
  readonly selectedSpanId = input<string | null>(null);

  readonly selectSpan = output<SpanTreeNode>();

  readonly formatCostUsd = formatCostUsd;
  readonly formatDurationMs = formatDurationMs;
  readonly formatTokens = formatTokens;

  bounds() {
    return computeWaterfallBounds(this.traceStartedAt(), this.traceDurationMs(), this.node());
  }
}
