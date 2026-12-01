import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { tournamentFieldLimits, tournamentRecordSchema } from '@uf-esports-hub/shared';
import { matches, tournaments, users } from '../src/db/schema.js';
import { migrateThrough } from './helpers/migrate-through.js';

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));
const startsAt = new Date('2027-01-10T16:00:00.000Z');
const endsAt = new Date('2027-01-10T18:00:00.000Z');

test('tournament migration upgrades a populated match database', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = drizzle(pg);
  await migrateThrough(db, 5);
  await pg.exec(await readFile(new URL('../seeds/teams.sql', import.meta.url), 'utf8'));
  const fixture = {
    teamId: '71000000-0000-4000-8000-000000000001',
    scheduledAt: startsAt,
    opponent: 'Visitors',
  };
  await db.insert(matches).values([
    fixture,
    { ...fixture, status: 'completed', teamScore: 2, opponentScore: 1 },
  ]);
  const [organizer] = await db.insert(users).values({
    username: 'organizer', email: 'organizer@example.test', hashedPassword: '!disabled', role: 'manager',
  }).returning();
  const tables = ['users', 'player_profiles', 'teams', 'team_memberships', 'matches'];
  const before = new Map<string, unknown[]>();
  for (const table of tables) {
    before.set(table, (await pg.query(`SELECT * FROM ${table} ORDER BY 1, 2`)).rows);
  }
  await migrate(db, { migrationsFolder });
  await migrate(db, { migrationsFolder });
  for (const table of tables) {
    assert.deepEqual((await pg.query(`SELECT * FROM ${table} ORDER BY 1, 2`)).rows, before.get(table));
  }
  assert.deepEqual(await db.select().from(tournaments), []);

  const event = { organizerId: organizer.id, name: 'Winter Open', game: 'Valorant', startsAt, endsAt };
  const [row, repeat] = await db.insert(tournaments).values([event, event]).returning();
  assert.notEqual(row.id, repeat.id);
  assert.deepEqual(tournamentRecordSchema.parse(row), row);
  assert.equal(row.location, '');
  assert.equal(row.description, '');

  await t.test('SQL enforces required fields and text limits', async () => {
    for (const field of ['organizer_id', 'name', 'game', 'location', 'description', 'starts_at', 'ends_at']) {
      await assert.rejects(pg.query(`UPDATE tournaments SET ${field} = NULL`), { code: '23502' });
    }
    for (const [field, limit] of Object.entries(tournamentFieldLimits)) {
      const update = `UPDATE tournaments SET ${field} = $1 WHERE id = $2`;
      await pg.query(update, ['x'.repeat(limit), row.id]);
      await assert.rejects(pg.query(update, ['x'.repeat(limit + 1), row.id]), { code: '22001' });
    }
    for (const field of ['name', 'game']) {
      await assert.rejects(pg.query(`UPDATE tournaments SET ${field} = $1`, [' \t']), { code: '23514' });
    }
  });

  await t.test('SQL rejects equal, inverted, and infinite bounds including single-boundary edits', async () => {
    for (const invalidEnd of [startsAt, new Date(startsAt.getTime() - 1), 'infinity']) {
      await assert.rejects(pg.query('UPDATE tournaments SET ends_at = $1', [invalidEnd]), { code: '23514' });
    }
    await assert.rejects(pg.query("UPDATE tournaments SET starts_at = '-infinity'"), { code: '23514' });
  });

  await t.test('the organizer relationship survives demotion and restricts account deletion', async () => {
    await assert.rejects(pg.query('UPDATE tournaments SET organizer_id = gen_random_uuid()'), { code: '23503' });
    await pg.query("UPDATE users SET role = 'player' WHERE id = $1", [organizer.id]);
    assert.deepEqual((await pg.query('SELECT DISTINCT organizer_id FROM tournaments')).rows, [
      { organizer_id: organizer.id },
    ]);
    await assert.rejects(pg.query('DELETE FROM users WHERE id = $1', [organizer.id]), { code: /^(23001|23503)$/ });
    await pg.exec('DELETE FROM tournaments');
    await pg.query('DELETE FROM users WHERE id = $1', [organizer.id]);
    assert.deepEqual((await pg.query('SELECT * FROM matches ORDER BY 1, 2')).rows, before.get('matches'));
  });
});
