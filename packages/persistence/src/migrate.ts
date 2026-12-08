import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_MIGRATIONS_DIR = resolve(CURRENT_DIR, '..', 'migrations');

export async function runMigrations(
  pool: Pool,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR
): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS "_evalloom_migrations" (
        "id" serial PRIMARY KEY,
        "filename" text NOT NULL UNIQUE,
        "applied_at" timestamp with time zone DEFAULT now() NOT NULL
      );
    `);

    const existingResult = await client.query<{ filename: string }>(
      'SELECT "filename" FROM "_evalloom_migrations"'
    );
    const appliedSet = new Set(existingResult.rows.map((row) => row.filename));

    const files = (await readdir(migrationsDir))
      .filter((file) => file.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    for (const filename of files) {
      if (appliedSet.has(filename)) {
        continue;
      }

      const sqlText = await readFile(resolve(migrationsDir, filename), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sqlText);
        await client.query(
          'INSERT INTO "_evalloom_migrations" ("filename") VALUES ($1)',
          [filename]
        );
        await client.query('COMMIT');
        applied.push(filename);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    return applied;
  } finally {
    client.release();
  }
}
