import { env } from './env.js';
import { createDatabase } from './db/client.js';
import { buildApp } from './app.js';

const database = await createDatabase({ url: env.DATABASE_URL, dataDir: env.DATABASE_URL ? undefined : './.data/pglite' });
if (!env.DATABASE_URL) console.log('ℹ  DATABASE_URL vazio: usando PostgreSQL embutido (PGlite) em ./.data/pglite');

const app = await buildApp({
  db: database.db,
  jwtSecret: env.JWT_SECRET,
  corsOrigins: env.corsOrigins,
  logger: env.NODE_ENV !== 'test',
  trustProxy: env.NODE_ENV === 'production',
});

const shutdown = async () => {
  await app.close();
  await database.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: env.PORT, host: '0.0.0.0' });
console.log(`🚀 API em http://localhost:${env.PORT}  ·  documentação em http://localhost:${env.PORT}/docs`);
