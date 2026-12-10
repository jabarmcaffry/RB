import assert from 'node:assert/strict';
import test from 'node:test';
import {readdir} from 'node:fs/promises';
import {MIGRATIONS} from './manifest.mjs';

test('canonical migration manifest covers every SQL migration exactly once', async () => {
  const files = (await readdir(new URL('./', import.meta.url)))
    .filter(name => name.endsWith('.sql'))
    .sort();
  assert.equal(new Set(MIGRATIONS).size, MIGRATIONS.length, 'migration versions must be unique');
  assert.deepEqual([...MIGRATIONS].sort(), files, 'the manifest must match the SQL directory');
  assert.ok(MIGRATIONS.indexOf('037_remove_standard_google_checks.sql') < MIGRATIONS.indexOf('038_account_settings_security.sql'));
});
