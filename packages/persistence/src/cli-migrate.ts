import { createDatabase } from './client.js';
import { runMigrations } from './migrate.js';

async function main(): Promise<void> {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  const handle = createDatabase(databaseUrl);
  try {
    const applied = await runMigrations(handle.pool);
    console.log(
      applied.length > 0
        ? `Applied migrations: ${applied.join(', ')}`
        : 'Database schema is up to date.'
    );
  } finally {
    await handle.close();
  }
}

void main().catch((error: unknown) => {
  console.error('Migration failed:', error);
  process.exitCode = 1;
});
