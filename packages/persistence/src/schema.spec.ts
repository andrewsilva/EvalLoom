import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  agentsTable,
  apiKeysTable,
  datasetItemsTable,
  datasetsTable,
  evaluationResultsTable,
  evaluationRunsTable,
  experimentsTable,
  experimentVariantsTable,
  projectsTable,
  spansTable,
  tracesTable,
} from './schema.js';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));

describe('@evalloom/persistence schema & migrations', () => {
  it('defines all MVP and Phase 3 evaluation tables', () => {
    expect(getTableName(projectsTable)).toBe('projects');
    expect(getTableName(apiKeysTable)).toBe('api_keys');
    expect(getTableName(agentsTable)).toBe('agents');
    expect(getTableName(tracesTable)).toBe('traces');
    expect(getTableName(spansTable)).toBe('spans');
    expect(getTableName(datasetsTable)).toBe('datasets');
    expect(getTableName(datasetItemsTable)).toBe('dataset_items');
    expect(getTableName(evaluationRunsTable)).toBe('evaluation_runs');
    expect(getTableName(evaluationResultsTable)).toBe('evaluation_results');
    expect(getTableName(experimentsTable)).toBe('experiments');
    expect(getTableName(experimentVariantsTable)).toBe('experiment_variants');
  });

  it('includes SQL migrations with idempotency, evaluation, and experiment indexes', () => {
    const initialPath = resolve(CURRENT_DIR, '..', 'migrations', '0000_initial_schema.sql');
    const initialSql = readFileSync(initialPath, 'utf8');

    expect(initialSql).toContain('CREATE TABLE IF NOT EXISTS "projects"');
    expect(initialSql).toContain('CREATE TABLE IF NOT EXISTS "api_keys"');
    expect(initialSql).toContain('CREATE TABLE IF NOT EXISTS "agents"');
    expect(initialSql).toContain('CREATE TABLE IF NOT EXISTS "traces"');
    expect(initialSql).toContain('CREATE TABLE IF NOT EXISTS "spans"');
    expect(initialSql).toContain('traces_project_external_id_uq');
    expect(initialSql).toContain('spans_trace_external_id_uq');

    const evalPath = resolve(CURRENT_DIR, '..', 'migrations', '0001_evaluations_schema.sql');
    const evalSql = readFileSync(evalPath, 'utf8');
    expect(evalSql).toContain('CREATE TABLE IF NOT EXISTS "datasets"');
    expect(evalSql).toContain('CREATE TABLE IF NOT EXISTS "dataset_items"');
    expect(evalSql).toContain('CREATE TABLE IF NOT EXISTS "evaluation_runs"');
    expect(evalSql).toContain('CREATE TABLE IF NOT EXISTS "evaluation_results"');

    const expPath = resolve(CURRENT_DIR, '..', 'migrations', '0002_experiments_schema.sql');
    const expSql = readFileSync(expPath, 'utf8');
    expect(expSql).toContain('CREATE TABLE IF NOT EXISTS "experiments"');
    expect(expSql).toContain('CREATE TABLE IF NOT EXISTS "experiment_variants"');
  });
});
