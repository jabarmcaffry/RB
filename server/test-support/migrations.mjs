import {readFile} from 'node:fs/promises';
import {MIGRATIONS} from '../migrations/manifest.mjs';

/** Apply the production schema history to a PGlite-compatible database. */
export async function applyTestMigrations(database, {beforeMigration} = {}) {
  for (const name of MIGRATIONS) {
    await beforeMigration?.(name, database);
    const source = await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
    await database.exec(source);
  }
}
