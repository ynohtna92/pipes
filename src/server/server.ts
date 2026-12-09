import type { Catalog, Distribution } from '../shared/types.ts';
import { connectDatabase, migrate, repository } from './database.ts';
import { createApp } from './app.ts';
import { DistributionCache } from './cache.ts';

try {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw Error('SESSION_SECRET must contain at least 32 characters');
  const ttl = Number(process.env.DISTRIBUTION_TTL_SECONDS || 30);
  if (!Number.isFinite(ttl) || ttl < 1 || ttl > 300)
    throw Error('DISTRIBUTION_TTL_SECONDS must be between 1 and 300');
  const sql = connectDatabase();
  await migrate(sql);
  const catalog: Catalog = (await Bun.file(
    new URL('./data/puzzles.json', import.meta.url),
  ).json()) as Catalog;

  const app = createApp({
    repo: repository(sql),
    catalog,
    devTools: process.env.VITE_DEV_TOOLS === 'true',
    secret,
    publicOrigin: process.env.PUBLIC_ORIGIN || '',
    secureCookie: process.env.COOKIE_SECURE === 'true',
    cache: new DistributionCache<Distribution>({ ttlMs: ttl * 1000 }),
  });

  const server = Bun.serve({
    hostname: '0.0.0.0',
    port: Number(process.env.PORT || 3000),
    maxRequestBodySize: 65536,
    fetch: app,
  });
  console.log(`Pipes game and REST API listening on port ${server.port}`);
  let stopping = false;

  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await server.stop();
    await sql.close({ timeout: 5 });
    process.exit(0);
  };
  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('SIGINT', () => {
    void shutdown();
  });
} catch (error) {
  console.error(
    'Backend startup failed:',
    error instanceof Error ? error.message : 'Unknown error',
  );
  process.exit(1);
}
