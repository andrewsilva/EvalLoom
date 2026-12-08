import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DashboardStore } from '../../core/dashboard.store';
import { formatTimestamp } from '../../core/formatters';

@Component({
  selector: 'evl-agents-page',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Agent Registry</h1>
        <p class="page-subtitle">
          Tracked agent versions, frameworks, default models, and runtime environments.
        </p>
      </div>
      <button class="btn" type="button" (click)="store.refreshActiveProjectData()">Refresh</button>
    </div>

    @if (store.errorMessage(); as error) {
      <div class="alert-error" role="alert">{{ error }}</div>
    }

    <div class="agents-layout">
      <section class="card">
        <h2 class="card-title">Registered Agents ({{ store.agents().length }})</h2>
        @if (store.agents().length === 0) {
          <div class="empty-state">
            No agents registered yet. Agents auto-register on span ingestion or can be created here.
          </div>
        } @else {
          <table class="data-table" data-testid="agents-table">
            <thead>
              <tr>
                <th>Name &amp; Version</th>
                <th>Framework</th>
                <th>Default Model</th>
                <th>Environment</th>
                <th>Tags</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              @for (agent of store.agents(); track agent.id) {
                <tr>
                  <td>
                    <div class="agent-name">{{ agent.name }}</div>
                    <div class="mono muted">v{{ agent.version }}</div>
                  </td>
                  <td>
                    <span class="badge badge-neutral">{{ agent.framework }}</span>
                  </td>
                  <td class="mono">{{ agent.defaultModel ?? '—' }}</td>
                  <td>
                    <span class="badge badge-ok">{{ agent.environment }}</span>
                  </td>
                  <td>
                    <div class="tag-list">
                      @for (tag of agent.tags; track tag) {
                        <span class="badge badge-neutral">{{ tag }}</span>
                      }
                    </div>
                  </td>
                  <td class="mono muted">{{ formatTimestamp(agent.updatedAt) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </section>

      <section class="card">
        <h2 class="card-title">Register Agent</h2>
        <form class="form-stack" (ngSubmit)="submitAgent()">
          <label class="field">
            <span>Agent Name *</span>
            <input
              class="input"
              name="agentName"
              required
              placeholder="e.g. billing-triage-agent"
              [(ngModel)]="name"
            />
          </label>

          <div class="two-col">
            <label class="field">
              <span>Version</span>
              <input class="input mono" name="version" [(ngModel)]="version" />
            </label>
            <label class="field">
              <span>Framework</span>
              <input class="input" name="framework" [(ngModel)]="framework" />
            </label>
          </div>

          <div class="two-col">
            <label class="field">
              <span>Default Model</span>
              <input
                class="input mono"
                name="defaultModel"
                placeholder="gpt-4o-mini / llama3.2"
                [(ngModel)]="defaultModel"
              />
            </label>
            <label class="field">
              <span>Environment</span>
              <select class="select" name="environment" [(ngModel)]="environment">
                <option value="development">development</option>
                <option value="staging">staging</option>
                <option value="production">production</option>
              </select>
            </label>
          </div>

          <label class="field">
            <span>Tags (comma-separated)</span>
            <input class="input" name="tags" placeholder="support, hybrid-llm" [(ngModel)]="tags" />
          </label>

          <button
            class="btn btn-primary"
            type="submit"
            [disabled]="submitting() || !name.trim() || !store.activeProject()"
          >
            {{ submitting() ? 'Saving...' : 'Register Agent' }}
          </button>
        </form>
      </section>
    </div>
  `,
  styles: `
    .agents-layout {
      display: grid;
      grid-template-columns: minmax(420px, 1.5fr) minmax(300px, 0.9fr);
      gap: 16px;
      align-items: start;
    }

    @media (max-width: 1080px) {
      .agents-layout {
        grid-template-columns: 1fr;
      }
    }

    .agent-name {
      font-weight: 600;
    }

    .muted {
      color: var(--text-muted);
      font-size: 12px;
    }

    .tag-list {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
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

    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12px;
      color: var(--text-secondary);
    }
  `,
})
export class AgentsPageComponent {
  readonly store = inject(DashboardStore);
  readonly submitting = signal(false);

  readonly formatTimestamp = formatTimestamp;

  name = '';
  version = '0.1.0';
  framework = 'custom';
  defaultModel = '';
  environment = 'development';
  tags = '';

  async submitAgent(): Promise<void> {
    if (!this.name.trim()) {
      return;
    }
    this.submitting.set(true);
    try {
      const parsedTags = this.tags
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0);

      const created = await this.store.registerAgent({
        name: this.name.trim(),
        version: this.version.trim() || '0.1.0',
        framework: this.framework.trim() || 'custom',
        ...(this.defaultModel.trim() ? { defaultModel: this.defaultModel.trim() } : {}),
        environment: this.environment,
        tags: parsedTags,
      });

      if (created) {
        this.name = '';
        this.defaultModel = '';
        this.tags = '';
      }
    } finally {
      this.submitting.set(false);
    }
  }
}
