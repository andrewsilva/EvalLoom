import { createApp } from './app.js';
import { loadApiConfig } from './config.js';
import { createPostgresDependencies } from './container.js';

async function main(): Promise<void> {
  const config = loadApiConfig();

  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required to start @evalloom/api');
  }

  const dependencies = await createPostgresDependencies(config.databaseUrl, {
    runMigrationsOnStart: config.runMigrationsOnStart,
  });

  const app = await createApp({
    dependencies,
    config,
  });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down EvalLoom API');
    try {
      await app.close();
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({
    host: config.host,
    port: config.port,
  });
}

main().catch((error: unknown) => {
  console.error('Failed to start EvalLoom API:', error);
  process.exit(1);
});
