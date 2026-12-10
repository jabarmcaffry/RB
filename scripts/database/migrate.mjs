import { readFile } from 'node:fs/promises';
import {createMigrationClient} from '../../server/third-party/database/pg-migration-adapter.mjs';
import {MIGRATIONS} from '../../server/migrations/manifest.mjs';

const connectionString = process.env.DATABASE_MIGRATION_URL;
if (!connectionString) throw new Error('Set DATABASE_MIGRATION_URL to Neon’s direct (non-pooler) connection string in the deployment environment.');
const client = createMigrationClient({ connectionString, ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 10_000, query_timeout: 60_000, application_name: 'rebur-schema-migrator' });
try {
  await client.connect();
  await client.query('select pg_advisory_lock(482946115)');
  await client.query('create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())');
  for (const migration of MIGRATIONS) {
    const prior = await client.query('select 1 from schema_migrations where version = $1', [migration]);
    if (prior.rowCount) { console.log(`${migration} already applied.`); continue; }
    const source = await readFile(new URL(`../../server/migrations/${migration}`, import.meta.url), 'utf8');
    await client.query('begin');
    try {
      await client.query(source);
      await client.query('insert into schema_migrations(version) values ($1)', [migration]);
      await client.query('commit');
      console.log(`Applied ${migration}.`);
    } catch (error) { await client.query('rollback'); throw error; }
  }
} finally {
  try { await client.query('select pg_advisory_unlock(482946115)'); } catch {}
  await client.end();
}
