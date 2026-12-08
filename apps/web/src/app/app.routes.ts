import type { Routes } from '@angular/router';
import { AgentsPageComponent } from './features/agents/agents-page.component';
import { OverviewPageComponent } from './features/overview/overview-page.component';
import { ProjectsSettingsPageComponent } from './features/settings/projects-settings-page.component';
import { TracesPageComponent } from './features/traces/traces-page.component';

export const appRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  { path: 'overview', component: OverviewPageComponent },
  { path: 'traces', component: TracesPageComponent },
  { path: 'traces/:traceId', component: TracesPageComponent },
  { path: 'agents', component: AgentsPageComponent },
  { path: 'settings', component: ProjectsSettingsPageComponent },
  { path: '**', redirectTo: 'overview' },
];
