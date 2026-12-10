import {neon} from '@neondatabase/serverless';

/** Create the app's SQL-tag port using the Neon serverless driver. */
export function createNeonSqlClient(connectionString) {
  return neon(connectionString, {fetchOptions: {cache: 'no-store'}});
}
