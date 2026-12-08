import { Component, computed, inject, signal } from '@angular/core';
import type { CaptureMode } from '@evalloom/contracts';
import { DashboardStore } from '../../core/dashboard.store';
import { formatTimestamp, slugifyProjectName } from '../../core/formatters';

@Component({
  selector: 'evl-projects-settings-page',
  standalone: true,
  imports: [],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Projects &amp; API Keys</h1>
        <p class="page-subtitle">
          Manage project privacy boundaries (capture modes) and project-scoped SDK ingestion keys.
        </p>
      </div>
    </div>

    @if (store.errorMessage(); as error) {
      <div class="alert-error" role="alert">{{ error }}</div>
    }

    <div class="settings-grid">
      <section class="card">
        <h2 class="card-title">Create Project</h2>
        <form class="form-stack" (submit)="submitProject($event)" data-testid="create-project-form">
          <label class="field">
            <span>Project Name *</span>
            <input
              class="input"
              name="projectName"
              required
              placeholder="e.g. Support Triage Prod"
              data-testid="project-name-input"
              [value]="projectName()"
              (input)="onProjectNameInput($event)"
            />
          </label>

          <label class="field">
            <span>Slug *</span>
            <input
              class="input mono"
              name="projectSlug"
              required
              placeholder="support-triage-prod"
              data-testid="project-slug-input"
              [value]="projectSlug()"
              (input)="onProjectSlugInput($event)"
            />
          </label>

          <label class="field">
            <span>Capture Mode (Privacy Default)</span>
            <select
              class="select"
              name="captureMode"
              data-testid="project-capture-mode"
              [value]="captureMode()"
              (change)="onCaptureModeChange($event)"
            >
              <option value="redacted">redacted (Recommended — masks secrets &amp; PII)</option>
              <option value="metadata_only">metadata_only (drops all input/output payloads)</option>
              <option value="full">full (retains payloads; still redacts credentials)</option>
            </select>
          </label>

          <label class="field">
            <span>Description</span>
            <input
              class="input"
              name="projectDescription"
              placeholder="Optional description"
              [value]="projectDescription()"
              (input)="onDescriptionChange($event)"
            />
          </label>

          <button
            class="btn btn-primary"
            type="submit"
            data-testid="create-project-submit"
            [disabled]="creatingProject() || !projectName().trim() || !projectSlug().trim()"
          >
            {{ creatingProject() ? 'Creating...' : 'Create Project' }}
          </button>
        </form>
      </section>

      <section class="card">
        <h2 class="card-title">
          API Keys
          @if (store.activeProject(); as active) {
            — {{ active.name }}
          }
        </h2>

        @if (!store.activeProject()) {
          <div class="empty-state">Select or create a project to manage API keys.</div>
        } @else {
          <form class="inline-form" (submit)="submitApiKey($event)" data-testid="create-key-form">
            <input
              class="input"
              name="keyName"
              required
              placeholder="Key name (e.g. sdk-local)"
              data-testid="api-key-name-input"
              [value]="apiKeyName()"
              (input)="onApiKeyNameChange($event)"
            />
            <button
              class="btn btn-primary"
              type="submit"
              data-testid="create-key-submit"
              [disabled]="creatingKey() || !apiKeyName().trim()"
            >
              Generate Key
            </button>
          </form>

          @if (store.newlyCreatedKey(); as created) {
            <div class="key-reveal" data-testid="created-api-key-banner">
              <div class="key-reveal-head">
                <strong>Copy your API key now — it will not be shown again:</strong>
                <button class="btn btn-sm" type="button" (click)="copyRawKey(created.rawKey)">
                  {{ copied() ? 'Copied!' : 'Copy Key' }}
                </button>
              </div>
              <code class="raw-key mono" data-testid="created-raw-key">{{ created.rawKey }}</code>
              <pre class="code-block">{{ sdkSnippet() }}</pre>
            </div>
          }

          @if (store.apiKeys().length === 0) {
            <div class="empty-state">No API keys created for this project yet.</div>
          } @else {
            <table class="data-table" data-testid="api-keys-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Prefix</th>
                  <th>Status</th>
                  <th>Last Used</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (key of store.apiKeys(); track key.id) {
                  <tr>
                    <td>{{ key.name }}</td>
                    <td class="mono">{{ key.keyPrefix }}...</td>
                    <td>
                      <span
                        class="badge"
                        [class.badge-ok]="key.revokedAt === null"
                        [class.badge-error]="key.revokedAt !== null"
                      >
                        {{ key.revokedAt === null ? 'active' : 'revoked' }}
                      </span>
                    </td>
                    <td class="mono muted">{{ formatTimestamp(key.lastUsedAt) }}</td>
                    <td class="actions-cell">
                      @if (key.revokedAt === null) {
                        <button
                          class="btn btn-danger btn-sm"
                          type="button"
                          (click)="store.revokeApiKey(key.id)"
                        >
                          Revoke
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        }
      </section>
    </div>
  `,
  styles: `
    .settings-grid {
      display: grid;
      grid-template-columns: minmax(320px, 0.9fr) minmax(420px, 1.3fr);
      gap: 16px;
      align-items: start;
    }

    @media (max-width: 1080px) {
      .settings-grid {
        grid-template-columns: 1fr;
      }
    }

    .form-stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .inline-form {
      display: flex;
      gap: 10px;
      margin-bottom: 14px;
    }

    .key-reveal {
      padding: 14px;
      border-radius: var(--radius-md);
      background: rgba(16, 185, 129, 0.08);
      border: 1px solid rgba(16, 185, 129, 0.35);
      margin-bottom: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .key-reveal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 13px;
      color: #6ee7b7;
    }

    .raw-key {
      display: block;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      background: var(--bg-canvas);
      border: 1px solid var(--border-subtle);
      color: #f8fafc;
      word-break: break-all;
    }

    .muted {
      color: var(--text-muted);
      font-size: 12px;
    }

    .actions-cell {
      text-align: right;
    }
  `,
})
export class ProjectsSettingsPageComponent {
  readonly store = inject(DashboardStore);

  readonly creatingProject = signal(false);
  readonly creatingKey = signal(false);
  readonly copied = signal(false);

  readonly formatTimestamp = formatTimestamp;

  readonly projectName = signal('');
  readonly projectSlug = signal('');
  readonly projectDescription = signal('');
  readonly captureMode = signal<CaptureMode>('redacted');
  private slugEditedManually = false;

  readonly apiKeyName = signal('');

  readonly sdkSnippet = computed(() => {
    const key = this.store.newlyCreatedKey()?.rawKey ?? 'evl_live_...';
    return [
      `import { createEvalLoomClient } from '@evalloom/sdk';`,
      ``,
      `const evalloom = createEvalLoomClient({`,
      `  endpoint: 'http://localhost:3100',`,
      `  apiKey: '${key}',`,
      `  agentName: 'my-agent',`,
      `});`,
    ].join('\n');
  });

  onProjectNameInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.projectName.set(value);
    if (!this.slugEditedManually) {
      this.projectSlug.set(slugifyProjectName(value));
    }
  }

  onProjectSlugInput(event: Event): void {
    this.slugEditedManually = true;
    this.projectSlug.set((event.target as HTMLInputElement).value);
  }

  onCaptureModeChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as CaptureMode;
    this.captureMode.set(value);
  }

  onDescriptionChange(event: Event): void {
    this.projectDescription.set((event.target as HTMLInputElement).value);
  }

  onApiKeyNameChange(event: Event): void {
    this.apiKeyName.set((event.target as HTMLInputElement).value);
  }

  async submitProject(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.projectName().trim() || !this.projectSlug().trim()) {
      return;
    }
    this.creatingProject.set(true);
    try {
      const description = this.projectDescription().trim();
      const created = await this.store.createProject({
        name: this.projectName().trim(),
        slug: this.projectSlug().trim(),
        captureMode: this.captureMode(),
        ...(description ? { description } : {}),
      });
      if (created) {
        this.projectName.set('');
        this.projectSlug.set('');
        this.projectDescription.set('');
        this.slugEditedManually = false;
      }
    } finally {
      this.creatingProject.set(false);
    }
  }

  async submitApiKey(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.apiKeyName().trim()) {
      return;
    }
    this.creatingKey.set(true);
    try {
      const created = await this.store.createApiKey(this.apiKeyName().trim());
      if (created) {
        this.apiKeyName.set('');
        this.copied.set(false);
      }
    } finally {
      this.creatingKey.set(false);
    }
  }

  async copyRawKey(rawKey: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(rawKey);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }
}
