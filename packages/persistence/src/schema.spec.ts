import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  agentsTable,
  apiKeysTable,
  projectsTable,
  spansTable,
  tracesTable,
} from './schema.js';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));

describe('@evalloom/persistence schema & migrations', () => {
  it('defines all five MVP tables', () => {
    expect(getTableName(projectsTable)).toBe('projects');
    expect(getTableName(apiKeysTable)).toBe('api_keys');
    expect(getTableName(agentsTable)).toBe('agents');
    expect(getTableName(tracesTable)).toBe('traces');
    expect(getTableName(spansTable)).toBe('spans');
  });

  it('includes initial SQL migration with idempotency unique indexes', () => {
    const migrationPath = resolve(CURRENT_DIR, '..', 'migrations', '0000_initial_schema.sql');
    const sql = readFileSync(migrationPath, 'utf8');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "projects"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "api_keys"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "agents"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "traces"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "spans"');
    expect(sql).toContain('traces_project_external_id_uq');
    expect(sql).toContain('spans_trace_external_id_uq');
  });
});
