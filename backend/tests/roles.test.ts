import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { canManageTeams } from '../src/auth/permissions.js';
import { setUserRole } from '../src/auth/roles.js';

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));
const ownerId = '70000000-0000-4000-8000-000000000001';
const playerId = '70000000-0000-4000-8000-000000000002';
const missingId = '70000000-0000-4000-8000-000000000003';

test('team permissions preserve the manager-only write policy', () => {
  assert.equal(canManageTeams('player'), false);
  assert.equal(canManageTeams('manager'), true);
  assert.equal(canManageTeams('admin'), false);
});

test('role migration preserves populated databases and seed reruns preserve explicit grants', async (t) => {
  const pg = new PGlite();
  const database = drizzle(pg);
  const previousFolder = await mkdtemp(path.join(tmpdir(), 'uf-esports-before-roles-'));
  t.after(async () => { await pg.close(); await rm(previousFolder, { recursive: true, force: true }); });
  const journal = JSON.parse(await readFile(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8'));
  const previousEntries = journal.entries.filter((entry: { idx: number }) => entry.idx < 4);
  await mkdir(path.join(previousFolder, 'meta'));
  await writeFile(path.join(previousFolder, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: previousEntries }));
  for (const entry of previousEntries) {
    await writeFile(path.join(previousFolder, `${entry.tag}.sql`), await readFile(path.join(migrationsFolder, `${entry.tag}.sql`)));
  }
  const seed = await readFile(new URL('../seeds/teams.sql', import.meta.url), 'utf8');
  await migrate(database, { migrationsFolder: previousFolder });
  await pg.exec(seed);
  await pg.query('UPDATE player_profiles SET bio = $1 WHERE user_id = $2', ['Saved profile', ownerId]);
  await pg.query('UPDATE teams SET description = $1 WHERE manager_id = $2', ['Saved team', ownerId]);
  const before = new Map<string, unknown[]>();
  for (const table of ['users', 'player_profiles', 'teams', 'team_memberships']) {
    before.set(table, (await pg.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows);
  }

  await t.test('existing accounts become players while all previous columns and relationships stay intact', async () => {
    await migrate(database, { migrationsFolder });
    for (const table of ['users', 'player_profiles', 'teams', 'team_memberships']) {
      const projection = table === 'users' ? "to_jsonb(t) - 'role'" : 'to_jsonb(t)';
      const rows = (await pg.query(`SELECT ${projection} AS row FROM ${table} t ORDER BY (${projection})::text`)).rows;
      assert.deepEqual(rows, before.get(table));
    }
    assert.deepEqual((await pg.query('SELECT role FROM users ORDER BY id')).rows, [{ role: 'player' }, { role: 'player' }]);
    await pg.query('INSERT INTO users (id, username, email, hashed_password) VALUES ($1, $2, $3, $4)', [
      missingId, 'new-player', 'new-player@example.test', 'original-test-hash',
    ]);
    assert.deepEqual((await pg.query('SELECT role FROM users WHERE id = $1', [missingId])).rows, [{ role: 'player' }]);
    await assert.rejects(pg.query('UPDATE users SET role = $1 WHERE id = $2', ['superadmin', ownerId]), { code: '22P02' });
    await assert.rejects(pg.query('UPDATE users SET role = NULL WHERE id = $1', [ownerId]), { code: '23502' });
  });

  await t.test('role assignment changes only the selected account and is repeatable', async () => {
    const original = (await pg.query('SELECT * FROM users WHERE id = $1', [ownerId])).rows[0];
    const assigned = await setUserRole(database, ownerId, 'manager');
    assert.equal(assigned.changed, true);
    assert.equal(assigned.role, 'manager');
    const after = (await pg.query('SELECT * FROM users WHERE id = $1', [ownerId])).rows[0];
    for (const column of ['id', 'username', 'email', 'hashed_password', 'created_at']) {
      assert.deepEqual(after[column], original[column]);
    }
    assert.equal((await setUserRole(database, ownerId, 'manager')).changed, false);
    assert.deepEqual((await pg.query('SELECT * FROM users WHERE id = $1', [ownerId])).rows[0], after);
    assert.deepEqual((await pg.query('SELECT role FROM users WHERE id = $1', [playerId])).rows, [{ role: 'player' }]);
    await assert.rejects(setUserRole(database, '90000000-0000-4000-8000-000000000001', 'admin'), /No account exists/);
  });

  await t.test('migration and ordinary seed reruns preserve roles, disabled hashes, and saved edits', async () => {
    await migrate(database, { migrationsFolder });
    await pg.exec(seed);
    await pg.exec(seed);
    assert.deepEqual((await pg.query('SELECT role, hashed_password FROM users WHERE id = $1', [ownerId])).rows, [
      { role: 'manager', hashed_password: '!disabled-demo-account' },
    ]);
    assert.deepEqual((await pg.query('SELECT bio FROM player_profiles WHERE user_id = $1', [ownerId])).rows, [{ bio: 'Saved profile' }]);
    assert.deepEqual((await pg.query('SELECT description FROM teams WHERE manager_id = $1', [ownerId])).rows, [
      { description: 'Saved team' }, { description: 'Saved team' },
    ]);
    await setUserRole(database, ownerId, 'player');
    await pg.exec(seed);
    assert.deepEqual((await pg.query('SELECT role FROM users WHERE id = $1', [ownerId])).rows, [{ role: 'player' }]);
  });
});
