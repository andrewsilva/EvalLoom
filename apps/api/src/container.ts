import {
  AgentService,
  EvaluationService,
  ExperimentService,
  ProjectService,
  ReplayService,
  TelemetryService,
} from '@evalloom/core';
import {
  createDatabase,
  PgAgentRepository,
  PgApiKeyRepository,
  PgEvaluationRepository,
  PgExperimentRepository,
  PgProjectRepository,
  PgTelemetryRepository,
  runMigrations,
  type DatabaseHandle,
} from '@evalloom/persistence';
import { createDefaultProviderRegistry } from '@evalloom/providers';

export interface AppDependencies {
  projectService: ProjectService;
  agentService: AgentService;
  telemetryService: TelemetryService;
  evaluationService?: EvaluationService;
  experimentService?: ExperimentService;
  replayService?: ReplayService;
  healthCheck: () => Promise<boolean>;
  close?: () => Promise<void>;
}

export async function createPostgresDependencies(
  databaseUrl: string,
  options?: { runMigrationsOnStart?: boolean }
): Promise<AppDependencies> {
  const handle: DatabaseHandle = createDatabase(databaseUrl);

  if (options?.runMigrationsOnStart) {
    await runMigrations(handle.pool);
  }

  const projects = new PgProjectRepository(handle.db);
  const apiKeys = new PgApiKeyRepository(handle.db);
  const agents = new PgAgentRepository(handle.db);
  const telemetry = new PgTelemetryRepository(handle.db);
  const evaluations = new PgEvaluationRepository(handle.db);
  const experiments = new PgExperimentRepository(handle.db);
  const llm = createDefaultProviderRegistry();

  const evaluationService = new EvaluationService({ projects, telemetry, evaluations, llm });
  const experimentService = new ExperimentService({
    projects,
    evaluations: evaluationService,
    experiments,
    llm,
  });
  const replayService = new ReplayService({ projects, telemetry, llm });

  return {
    projectService: new ProjectService({ projects, apiKeys }),
    agentService: new AgentService({ projects, agents }),
    telemetryService: new TelemetryService({ agents, telemetry }),
    evaluationService,
    experimentService,
    replayService,
    async healthCheck() {
      try {
        await handle.pool.query('SELECT 1');
        return true;
      } catch {
        return false;
      }
    },
    async close() {
      await handle.close();
    },
  };
}
