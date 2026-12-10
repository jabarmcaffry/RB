import {createNeonSqlClient} from '../third-party/database/neon-adapter.mjs';

let client;
export function database() {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error('Database is not configured'), { status: 503, code: 'database_unavailable' });
  client ??= createNeonSqlClient(process.env.DATABASE_URL);
  return client;
}

export async function healthDatabase() {
  try { await database()`select 1 as ok`; return { configured: true, healthy: true }; }
  catch { return { configured: !!process.env.DATABASE_URL, healthy: false }; }
}
