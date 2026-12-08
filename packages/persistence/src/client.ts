import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import { schema } from './schema.js';

export type EvalLoomDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseHandle {
  db: EvalLoomDatabase;
  pool: Pool;
  close(): Promise<void>;
}

export function createDatabase(connectionStringOrConfig: string | PoolConfig): DatabaseHandle {
  const pool =
    typeof connectionStringOrConfig === 'string'
      ? new Pool({ connectionString: connectionStringOrConfig })
      : new Pool(connectionStringOrConfig);

  const db = drizzle(pool, { schema });

  return {
    db,
    pool,
    async close() {
      await pool.end();
    },
  };
}
