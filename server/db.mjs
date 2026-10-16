import { neon } from '@neondatabase/serverless';

let client;
export function database() {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error('Database is not configured'), { status: 503, code: 'database_unavailable' });
  client ??= neon(process.env.DATABASE_URL, { fetchOptions: { cache: 'no-store' } });
  return client;
}

export async function healthDatabase() {
  try { await database()`select 1 as ok`; return { configured: true, healthy: true }; }
  catch { return { configured: !!process.env.DATABASE_URL, healthy: false }; }
}
