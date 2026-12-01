import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import type { PoolClient } from 'pg';

if (process.env.NODE_ENV === 'production') {
  console.error('Team fixtures are for development databases.');
  process.exitCode = 1;
} else {
  const { pool } = await import('../db/index.js');
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    const seed = await readFile(new URL('../../seeds/teams.sql', import.meta.url), 'utf8');
    await client.query(seed);
    console.log('Team development fixtures applied; existing records and role grants were preserved.');
  } catch {
    await client?.query('ROLLBACK').catch(() => {});
    console.error('Unable to seed teams. Check the database connection and apply migrations first.');
    process.exitCode = 1;
  } finally {
    client?.release();
    await pool.end();
  }
}
