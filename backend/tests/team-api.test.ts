import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { teamPaths, toTeam } from '@uf-esports-hub/shared';
import { teams, users } from '../src/db/schema.js';
import type { TeamStore, VerifiedTeamIdentity } from '../src/routes/teams/index.js';

process.env.DATABASE_URL = 'postgresql://unused:unused@localhost/unused';
process.env.JWT_SECRET = 'test-only-signing-secret-with-at-least-32-bytes';
process.env.JWT_EXPIRES_IN_SECONDS = '900';
const { createTeamRouter, TeamConflictError } = await import('../src/routes/teams/index.js');
const { createTeamStore } = await import('../src/routes/teams/store.js');
const { createAccessToken } = await import('../src/auth/tokens.js');
const { pool } = await import('../src/db/index.js');

const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const player = '33333333-3333-4333-8333-333333333333';
const admin = '44444444-4444-4444-8444-444444444444';
const missing = '55555555-5555-4555-8555-555555555555';
const valid = { name: 'Gator Valorant', game: 'Valorant', description: 'Campus team' };

test('team routes with verified JWTs and disposable PostgreSQL persistence', async (t) => {
  const pg = new PGlite();
  const database = drizzle(pg);
  t.after(async () => { await pg.close(); await pool.end(); });
  await migrate(database, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  await database.insert(users).values([alice, bob, player, admin].map((id, index) => ({
    id, username: `test-user-${index}`, email: `test-${index}@example.test`, hashedPassword: 'disabled-test-account',
  })));
  const persistentStore = createTeamStore(database);
  const roles = new Map<string, VerifiedTeamIdentity['role']>([
    [alice, 'manager'], [bob, 'manager'], [player, 'player'], [admin, 'admin'],
  ]);
  const store: TeamStore = {
    ...persistentStore,
    async findIdentity(userId) {
      const identity = await persistentStore.findIdentity(userId);
      // Test-only trusted role source; requests never choose their role.
      return identity ? { ...identity, role: roles.get(userId) ?? null } : null;
    },
  };
  const tokens = new Map(await Promise.all([alice, bob, player, admin, missing].map(async id => (
    [id, (await createAccessToken(id)).accessToken] as const
  ))));
  async function setup(providedStore = store) {
    const app = express();
    app.use(express.json());
    app.use(teamPaths.list, createTeamRouter({ store: providedStore }));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    t.after(() => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }));
    return async (method: string, path = '', body?: unknown, token = tokens.get(alice)!, headers = {}) => (
      fetch(`http://127.0.0.1:${address.port}${teamPaths.list}${path}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    );
  }
  const request = await setup();
  t.beforeEach(async () => { await database.delete(teams); });

  await t.test('manager creates a team with Location and reads persisted public data', async () => {
    const response = await request('POST', '', { ...valid, name: ' Gator Valorant ' });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const created = await response.json();
    assert.equal(response.headers.get('location'), teamPaths.detail(created.id));
    assert.deepEqual(created, { ...valid, id: created.id, managerId: alice });
    assert.deepEqual(await (await request('GET')).json(), { teams: [created] });
    assert.deepEqual(await (await request('GET', `/${created.id}`, undefined, tokens.get(player))).json(), created);
    assert.deepEqual(await (await request('GET', `/${created.id}`, undefined, tokens.get(admin))).json(), created);
  });

  await t.test('only the owning manager can update; absent and foreign teams return the same 404', async () => {
    const created = await (await request('POST', '', valid)).json();
    const foreign = await request('PATCH', `/${created.id}`, { name: 'Stolen' }, tokens.get(bob));
    const absent = await request('PATCH', `/${missing}`, { name: 'Missing' });
    assert.equal(foreign.status, 404);
    assert.equal(absent.status, 404);
    assert.deepEqual(await foreign.json(), await absent.json());
    const changed = await request('PATCH', `/${created.id}`, { description: '' });
    assert.equal(changed.status, 200);
    assert.deepEqual(await changed.json(), { ...created, description: '' });
    assert.deepEqual(await (await request('GET', `/${created.id}`)).json(), { ...created, description: '' });
  });

  await t.test('invalid and deleted-account sessions cannot access any route', async () => {
    for (const token of ['', 'forged', tokens.get(missing)!]) {
      for (const [method, path, body] of [
        ['GET', '', undefined], ['GET', `/${missing}`, undefined],
        ['POST', '', valid], ['PATCH', `/${missing}`, { name: 'Changed' }],
      ] as const) {
        const response = await request(method, path, body, token);
        assert.equal(response.status, 401);
        assert.ok(response.headers.get('www-authenticate'));
      }
    }
    assert.deepEqual(await persistentStore.list(), []);
  });

  await t.test('player, admin, and unavailable roles cannot write or spoof a role through headers', async () => {
    const defaultRequest = await setup(persistentStore);
    assert.deepEqual(await persistentStore.findIdentity(alice), { id: alice, role: null });
    for (const token of [tokens.get(player), tokens.get(admin)]) {
      assert.equal((await request('POST', '', valid, token, { 'X-Role': 'manager' })).status, 403);
      assert.equal((await request('PATCH', `/${missing}`, { name: 'Changed' }, token)).status, 403);
    }
    assert.equal((await defaultRequest('GET')).status, 200);
    assert.equal((await defaultRequest('POST', '', valid)).status, 403);
    assert.equal((await defaultRequest('PATCH', `/${missing}`, { name: 'Changed' })).status, 403);
  });

  await t.test('rejects protected fields, empty writes, invalid UUIDs, and oversized values', async () => {
    for (const body of [
      { ...valid, managerId: bob }, { ...valid, role: 'manager' }, { ...valid, id: missing },
      { ...valid, name: ' ' }, { ...valid, game: '' }, { ...valid, description: null },
      { ...valid, name: 'x'.repeat(101) }, { ...valid, game: 'x'.repeat(81) },
      { ...valid, description: 'x'.repeat(501) },
    ]) {
      assert.equal((await request('POST', '', body)).status, 400);
    }
    assert.equal((await request('PATCH', `/${missing}`, {})).status, 400);
    assert.equal((await request('PATCH', `/${missing}`, { managerId: bob })).status, 400);
    assert.equal((await request('GET', '/bad-id')).status, 400);
    assert.equal((await request('PATCH', '/bad-id', { name: 'Changed' })).status, 400);
    assert.equal((await request('GET', `/${missing}`)).status, 404);
  });

  await t.test('real name/game conflicts map to 409 on both insert and update', async () => {
    await request('POST', '', valid);
    const conflict = await request('POST', '', { ...valid, name: ' gator VALORANT ', game: ' valorant ' });
    assert.equal(conflict.status, 409);
    const second = await (await request('POST', '', { ...valid, game: 'Rocket League' })).json();
    const update = await request('PATCH', `/${second.id}`, { game: 'valorant' });
    assert.equal(update.status, 409);
    assert.deepEqual(await conflict.json(), { message: 'Team conflicts with an existing record.' });
    await assert.rejects(persistentStore.create(alice, valid), TeamConflictError);
  });

  await t.test('saved text is preserved and account data and timestamps stay private', async () => {
    const [record] = await database.insert(teams).values({
      ...valid, name: ' Gators ', game: ' Valorant ', description: ' Saved text ', managerId: alice,
    }).returning();
    const expected = toTeam(record);
    assert.deepEqual(await (await request('GET', `/${record.id}`)).json(), expected);
    assert.deepEqual(await (await request('GET')).json(), { teams: [expected] });
    assert.equal(expected.description, ' Saved text ');
    const before = record.updatedAt;
    await persistentStore.update(record.id, alice, { description: 'Changed' });
    const [updated] = await database.select().from(teams).where(eq(teams.id, record.id));
    assert.ok(updated.updatedAt >= before);
    assert.equal(await persistentStore.update(record.id, bob, { name: 'Stolen' }), null);
    assert.equal((await persistentStore.detail(record.id))?.name, ' Gators ');
  });

  await t.test('unexpected failures return generic JSON without database details', async () => {
    t.mock.method(console, 'error', () => {});
    const fail = async (): Promise<never> => { throw new Error('secret SQL and connection details'); };
    const broken = await setup({ ...store, list: fail, detail: fail, create: fail, update: fail });
    for (const [method, path, body] of [
      ['GET', '', undefined], ['GET', `/${missing}`, undefined],
      ['POST', '', valid], ['PATCH', `/${missing}`, { name: 'Changed' }],
    ] as const) {
      const response = await broken(method, path, body);
      assert.equal(response.status, 500);
      const payload = await response.json();
      assert.deepEqual(Object.keys(payload), ['message']);
      assert.doesNotMatch(payload.message, /SQL|secret|connection/);
    }
    const accountFailure = await setup({ ...store, findIdentity: fail });
    assert.equal((await accountFailure('GET')).status, 500);
  });
});
