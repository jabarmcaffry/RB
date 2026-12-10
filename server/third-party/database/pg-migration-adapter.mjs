import pg from 'pg';
export function createMigrationClient(options){return new pg.Client(options);}
