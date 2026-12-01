import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq } from 'drizzle-orm';
import { matchPaths, toMatch } from '@uf-esports-hub/shared';
import { matches, teams, users } from '../src/db/schema.js';

process.env.DATABASE_URL = 'postgresql://unused:unused@localhost/unused';
process.env.JWT_SECRET = 'test-only-signing-secret-with-at-least-32-bytes';
process.env.JWT_EXPIRES_IN_SECONDS = '900';
const { createMatchRouter } = await import('../src/routes/matches/index.js');
const { createMatchStore } = await import('../src/routes/matches/store.js');
const { createAccessToken } = await import('../src/auth/tokens.js');
const { pool } = await import('../src/db/index.js');

const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const player = '33333333-3333-4333-8333-333333333333';
const admin = '44444444-4444-4444-8444-444444444444';
const teamA = '55555555-5555-4555-8555-555555555555';
const teamB = '66666666-6666-4666-8666-666666666666';
const nonexistent = '77777777-7777-4777-8777-777777777777';
const at = '2026-12-08T20:00:00.000Z';
const valid = { teamId: teamA, opponent: 'Seminoles', scheduledAt: at, location: 'Online', notes: '' };

test('PBI-13 match API: authenticated routes and disposable PostgreSQL persistence', async (t) => {
  const pg = new PGlite();
  const database = drizzle(pg);
  t.after(async () => { await pg.close(); await pool.end(); });
  await migrate(database, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  await database.insert(users).values([
    { id: alice, role: 'manager', username: 'alice', email: 'alice@example.test', hashedPassword: 'test-hash' },
    { id: bob, role: 'manager', username: 'bob', email: 'bob@example.test', hashedPassword: 'test-hash' },
    { id: player, role: 'player', username: 'player', email: 'player@example.test', hashedPassword: 'test-hash' },
    { id: admin, role: 'admin', username: 'admin', email: 'admin@example.test', hashedPassword: 'test-hash' },
  ]);
  await database.insert(teams).values([
    { id: teamA, managerId: alice, name: 'Team A', game: 'Valorant', description: '' },
    { id: teamB, managerId: bob, name: 'Team B', game: 'Valorant', description: '' },
  ]);
  const tokens = new Map(await Promise.all([alice, bob, player, admin].map(async id =>
    [id, (await createAccessToken(id)).accessToken] as const,
  )));
  const app = express();
  app.use(express.json());
  app.use(matchPaths.list, createMatchRouter({ store: createMatchStore(database) }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const request = async (method: string, path = '', body?: unknown, token?: string) =>
    fetch(`http://127.0.0.1:${address.port}${matchPaths.list}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const asAlice = tokens.get(alice)!;
  const asBob = tokens.get(bob)!;
  const asPlayer = tokens.get(player)!;
  const asAdmin = tokens.get(admin)!;
  t.beforeEach(async () => { await database.delete(matches); });

  await t.test('missing/invalid bearer authentication is rejected for reads and writes', async () => {
    assert.equal((await request('GET', `?from=${encodeURIComponent(at)}&to=${encodeURIComponent('2026-12-09T00:00:00Z')}`)).status, 401);
    assert.equal((await request('POST', '', valid)).status, 401);
    assert.equal((await request('POST', '', valid, 'tampered-token')).status, 401);
  });

  await t.test('manager creates match; saved response and Location are public and correct', async () => {
    const result = await request('POST', '', valid, asAlice);
    assert.equal(result.status, 201);
    const json = await result.json();
    assert.equal(result.headers.get('location'), matchPaths.detail(json.id));
    assert.deepEqual(json, {
      id: json.id, teamId: teamA, opponent: valid.opponent,
      scheduledAt: at, location: 'Online', notes: '', status: 'scheduled', result: null,
    });
    const [dbRow] = await database.select().from(matches).where(eq(matches.id, json.id));
    assert.deepEqual(toMatch(dbRow), json);
    const detail = await request('GET', `/${json.id}`, undefined, asPlayer);
    assert.equal(detail.status, 200);
    assert.deepEqual(await detail.json(), json);
  });

  await t.test('readers get sorted half-open calendar ranges and optional team filter', async () => {
    const later = '2026-12-09T00:00:00.000Z';
    const first = await (await request('POST', '', valid, asAlice)).json();
    const second = await (await request('POST', '', { ...valid, teamId: teamB, scheduledAt: later }, asBob)).json();
    const query = `?from=${encodeURIComponent(at)}&to=${encodeURIComponent(later)}`;
    const response = await request('GET', query, undefined, asAdmin);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).matches.map((m: {id:string}) => m.id), [first.id]);
    const all = await request('GET', `?from=${encodeURIComponent(at)}&to=${encodeURIComponent('2026-12-10T00:00:00Z')}`, undefined, asPlayer);
    assert.deepEqual((await all.json()).matches.map((m: {id:string}) => m.id), [first.id, second.id]);
    const filtered = await request('GET', `?from=${encodeURIComponent(at)}&to=${encodeURIComponent('2026-12-10T00:00:00Z')}&teamId=${teamB}`, undefined, asPlayer);
    assert.deepEqual((await filtered.json()).matches.map((m: {id:string}) => m.id), [second.id]);
  });

  await t.test('only current owning manager can create, edit and delete', async () => {
    assert.equal((await request('POST', '', valid, asPlayer)).status, 403);
    assert.equal((await request('POST', '', valid, asAdmin)).status, 403);
    assert.equal((await request('POST', '', { ...valid, teamId: teamB }, asAlice)).status, 404);
    assert.equal((await request('POST', '', { ...valid, teamId: nonexistent }, asAlice)).status, 404);
    const created = await (await request('POST', '', valid, asAlice)).json();
    const foreign = await request('PATCH', `/${created.id}`, { notes: 'Unauthorized' }, asBob);
    const absent = await request('PATCH', `/${nonexistent}`, { notes: 'Missing' }, asBob);
    assert.equal(foreign.status, 404);
    assert.deepEqual(await foreign.json(), await absent.json());
    assert.equal((await request('DELETE', `/${created.id}`, undefined, asBob)).status, 404);
    assert.equal((await request('DELETE', `/${created.id}`, undefined, asPlayer)).status, 403);
    assert.equal((await request('PATCH', `/${created.id}`, { notes: 'Unauthorized' }, asAdmin)).status, 403);
    const updated = await request('PATCH', `/${created.id}`, { opponent: ' Miami ', notes: 'Updated' }, asAlice);
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).opponent, 'Miami');
    assert.equal((await (await request('GET', `/${created.id}`, undefined, asPlayer)).json()).notes, 'Updated');
    assert.equal((await request('DELETE', `/${created.id}`, undefined, asAlice)).status, 204);
    assert.equal((await request('GET', `/${created.id}`, undefined, asAlice)).status, 404);
  });

  await t.test('schema protects IDs, result fields and scheduling lifecycle', async () => {
    for (const invalid of [
      { ...valid, managerId: bob },
      { ...valid, status: 'completed' },
      { ...valid, result: { teamScore: 2, opponentScore: 1 } },
      { ...valid, scheduledAt: '2026-12-01T12:00:00' },
      { ...valid, opponent: '  ' },
    ]) assert.equal((await request('POST', '', invalid, asAlice)).status, 400);
    assert.equal((await request('GET', '/not-a-uuid', undefined, asAlice)).status, 400);
    assert.equal((await request('GET', '?from=2026-12-01T00:00:00Z', undefined, asAlice)).status, 400);
    assert.equal((await request('GET', `?from=${encodeURIComponent(at)}&to=${encodeURIComponent('2027-12-10T00:00:00Z')}`, undefined, asAlice)).status, 400);
    const created = await (await request('POST', '', valid, asAlice)).json();
    for (const invalid of [{ status: 'completed' }, { teamId: teamB }, { teamScore: 1 }, { result: null }, {}, { opponent: '' }]) {
      assert.equal((await request('PATCH', `/${created.id}`, invalid, asAlice)).status, 400);
    }
    assert.equal((await request('PATCH', `/${created.id}`, { status: 'cancelled' }, asAlice)).status, 200);
    assert.equal((await request('PATCH', `/${created.id}`, { status: 'scheduled' }, asAlice)).status, 200);
  });

  await t.test('completed match cannot be edited or deleted without clearing result', async () => {
    const created = await (await request('POST', '', valid, asAlice)).json();
    await database.update(matches).set({
      status: 'completed', teamScore: 2, opponentScore: 1,
    }).where(eq(matches.id, created.id));
    const update = await request('PATCH', `/${created.id}`, { notes: 'Unsafe edit' }, asAlice);
    assert.equal(update.status, 409);
    assert.equal((await request('DELETE', `/${created.id}`, undefined, asAlice)).status, 409);
    assert.equal((await request('PATCH', `/${created.id}`, { notes: 'Unsafe edit' }, asBob)).status, 404);
    const [stored] = await database.select().from(matches).where(and(eq(matches.id, created.id), eq(matches.status, 'completed')));
    assert.equal(stored.notes, '');
    assert.equal(stored.teamScore, 2);
  });

  await t.test('deleted actor or downgraded role loses access immediately', async () => {
    await database.update(users).set({ role: 'player' }).where(eq(users.id, alice));
    assert.equal((await request('POST', '', valid, asAlice)).status, 403);
    await database.update(users).set({ role: 'manager' }).where(eq(users.id, alice));
    // Existing verified JWTs cannot be used to invent role permissions.
    assert.equal((await request('POST', '', valid, asAlice)).status, 201);
  });
});
