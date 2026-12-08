import { Component, type OnInit, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DashboardStore } from './core/dashboard.store';

@Component({
  selector: 'evl-root',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-mark" aria-hidden="true">EL</div>
          <div>
            <div class="brand-name">EvalLoom</div>
            <div class="brand-sub">Agent Observability</div>
          </div>
        </div>

        <div class="project-switcher">
          <label class="switcher-label" for="active-project-select">Project</label>
          <select
            id="active-project-select"
            class="select"
            data-testid="project-selector"
            [value]="store.activeProjectId() ?? ''"
            (change)="onProjectSelected($event)"
          >
            @if (store.projects().length === 0) {
              <option value="">No projects</option>
            }
            @for (project of store.projects(); track project.id) {
              <option [value]="project.id">{{ project.name }}</option>
            }
          </select>

          @if (store.activeProject(); as active) {
            <div class="project-pill">
              <span class="mono">{{ active.slug }}</span>
              <span class="badge badge-neutral">{{ active.captureMode }}</span>
            </div>
          }
        </div>

        <nav class="nav" aria-label="Primary navigation">
          <a
            class="nav-link"
            routerLink="/overview"
            routerLinkActive="active"
            data-testid="nav-overview"
          >
            Overview
          </a>
          <a
            class="nav-link"
            routerLink="/traces"
            routerLinkActive="active"
            data-testid="nav-traces"
          >
            Traces
          </a>
          <a
            class="nav-link"
            routerLink="/evaluations"
            routerLinkActive="active"
            data-testid="nav-evaluations"
          >
            Evaluations
          </a>
          <a
            class="nav-link"
            routerLink="/experiments"
            routerLinkActive="active"
            data-testid="nav-experiments"
          >
            Experiments
          </a>
          <a
            class="nav-link"
            routerLink="/agents"
            routerLinkActive="active"
            data-testid="nav-agents"
          >
            Agents
          </a>
          <a
            class="nav-link"
            routerLink="/settings"
            routerLinkActive="active"
            data-testid="nav-settings"
          >
            Projects &amp; Keys
          </a>
        </nav>

        <div class="sidebar-footer">
          <div class="status-row">
            <span
              class="status-dot"
              [class.up]="store.apiHealthy() === true"
              [class.down]="store.apiHealthy() === false"
            ></span>
            <span>
              @if (store.apiHealthy() === true) {
                API Connected (v{{ store.apiVersion() }})
              } @else if (store.apiHealthy() === false) {
                API Unreachable
              } @else {
                Connecting...
              }
            </span>
          </div>
          <a class="docs-link" href="/docs" target="_blank" rel="noreferrer"
            >OpenAPI Docs &nearr;</a
          >
        </div>
      </aside>

      <main class="main-content">
        <router-outlet />
      </main>
    </div>
  `,
  styles: `
    .shell {
      display: grid;
      grid-template-columns: 252px minmax(0, 1fr);
      min-height: 100vh;
    }

    @media (max-width: 860px) {
      .shell {
        grid-template-columns: 1fr;
      }
    }

    .sidebar {
      background: var(--bg-surface);
      border-right: 1px solid var(--border-subtle);
      padding: 20px 16px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 11px;
    }

    .brand-mark {
      width: 34px;
      height: 34px;
      border-radius: 9px;
      background: linear-gradient(135deg, var(--accent), var(--cyan));
      color: #0b0f17;
      font-weight: 800;
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      letter-spacing: -0.02em;
    }

    .brand-name {
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .brand-sub {
      font-size: 11px;
      color: var(--text-muted);
    }

    .project-switcher {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .switcher-label {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }

    .project-pill {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
      color: var(--text-secondary);
      padding: 2px 2px 0;
    }

    .nav {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 1;
    }

    .nav-link {
      padding: 9px 12px;
      border-radius: var(--radius-sm);
      font-size: 13px;
      font-weight: 500;
      color: var(--text-secondary);
      transition:
        background 110ms ease,
        color 110ms ease;
    }

    .nav-link:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }

    .nav-link.active {
      background: var(--accent-soft);
      color: #c7d2fe;
      font-weight: 600;
    }

    .sidebar-footer {
      border-top: 1px solid var(--border-subtle);
      padding-top: 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12px;
      color: var(--text-secondary);
    }

    .status-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--warn);
    }

    .status-dot.up {
      background: var(--ok);
    }

    .status-dot.down {
      background: var(--error);
    }

    .docs-link {
      color: var(--accent);
      font-weight: 500;
    }

    .main-content {
      padding: 26px 30px;
      max-width: 1520px;
      width: 100%;
    }
  `,
})
export class AppComponent implements OnInit {
  readonly store = inject(DashboardStore);

  ngOnInit(): void {
    void this.store.initialize();
  }

  onProjectSelected(event: Event): void {
    const projectId = (event.target as HTMLSelectElement).value;
    if (projectId) {
      void this.store.selectProject(projectId);
    }
  }
}
