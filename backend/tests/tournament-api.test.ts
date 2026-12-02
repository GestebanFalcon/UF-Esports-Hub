import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { tournamentPaths, type Tournament, type TournamentSummary, type UserRole } from '@uf-esports-hub/shared';
import { tournaments, users } from '../src/db/schema.js';

process.env.DATABASE_URL = 'postgresql://unused:unused@localhost/unused';
process.env.JWT_SECRET = 'test-only-signing-secret-with-at-least-32-bytes';
const { app } = await import('../src/app.js');
const { createAccessToken } = await import('../src/auth/tokens.js');
const { pool } = await import('../src/db/index.js');
const { createTournamentStore, tournamentStore } = await import('../src/routes/tournaments/store.js');

const { list, detail } = tournamentPaths;
const startsAt = '2027-01-10T16:00:00.000Z';
const endsAt = '2027-01-10T18:00:00.000Z';
const input = { name: 'Gator Open', game: 'Valorant', startsAt, endsAt };
const absent = '77777777-7777-4777-8777-777777777777';
const missing = { message: 'Tournament not found' };
const invalidRange = { message: 'Invalid tournament', fieldErrors: { endsAt: ['End must be later than start'] } };

test('mounted tournament API with signed sessions and a migrated database', async t => {
  const pg = new PGlite();
  const database = drizzle(pg);
  t.after(async () => { await pg.close(); await pool.end(); });
  await migrate(database, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });

  async function account(username: string, role: UserRole) {
    const [row] = await database.insert(users).values({
      username, role, email: `${username}@example.test`, hashedPassword: '!disabled',
    }).returning({ id: users.id });
    return { id: row.id, token: (await createAccessToken(row.id)).accessToken };
  }
  const organizer = await account('organizer', 'manager');
  const other = await account('other', 'manager');
  const player = await account('player', 'player');
  const admin = await account('admin', 'admin');
  let now: Date;
  const store = createTournamentStore(database, () => now);
  // Exercise the production router mount with the store pointed at the disposable database.
  for (const method of ['findRole', 'list', 'detail', 'create', 'update'] as const) {
    t.mock.method(tournamentStore, method, store[method]);
  }
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  function request(method: string, path: string, token?: string, body?: unknown) {
    return fetch(baseUrl + path, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async function create(body: unknown = input): Promise<Tournament> {
    const response = await request('POST', list, organizer.token, body);
    assert.equal(response.status, 201);
    const saved = await response.json();
    assert.equal(response.headers.get('location'), detail(saved.id));
    return saved;
  }
  async function read(path: string, token = player.token) {
    const response = await request('GET', path, token);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  }
  t.beforeEach(async () => {
    now = new Date('2027-01-09T00:00:00Z');
    await database.delete(tournaments);
    await database.update(users).set({ role: 'manager' }).where(eq(users.id, organizer.id));
  });

  await t.test('empty list succeeds and a missing detail returns the documented error', async () => {
    assert.deepEqual(await read(list), { tournaments: [] });
    const response = await request('GET', detail(absent), player.token);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), missing);
  });

  await t.test('publish and reschedule return exact public fields across sessions and reloads', async () => {
    const saved = await create({ ...input, name: ' Gator Open ', location: ' Online ' });
    const path = detail(saved.id);
    const summary = { id: saved.id, ...input, status: 'upcoming' };
    const expected = { ...summary, organizerId: organizer.id, location: 'Online', description: '' };
    assert.deepEqual(saved, expected);
    assert.deepEqual(await read(list), { tournaments: [summary] });
    assert.deepEqual(await read(path, other.token), expected);

    const rescheduled = { endsAt: '2027-01-10T19:00:00.000Z' };
    const response = await request('PATCH', path, organizer.token, rescheduled);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ...expected, ...rescheduled });
    assert.deepEqual(await read(path), { ...expected, ...rescheduled });
    assert.deepEqual(await read(list, admin.token), { tournaments: [{ ...summary, ...rescheduled }] });

    const cleared = await request('PATCH', path, organizer.token, { location: '  ' });
    assert.equal(cleared.status, 200);
    assert.deepEqual(await read(path), { ...expected, ...rescheduled, location: '' });
  });

  await t.test('status changes at start and end and the organizer can reschedule a completed event', async () => {
    const saved = await create();
    const path = detail(saved.id);
    for (const [instant, status] of [
      ['2027-01-10T15:59:59.999Z', 'upcoming'],
      [startsAt, 'in_progress'],
      ['2027-01-10T17:59:59.999Z', 'in_progress'],
      [endsAt, 'completed'],
    ]) {
      now = new Date(instant);
      assert.equal((await read(path)).status, status);
      assert.equal((await read(list)).tournaments[0].status, status);
    }
    const response = await request('PATCH', path, organizer.token, {
      startsAt: '2027-01-11T16:00:00Z', endsAt: '2027-01-11T18:00:00Z',
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'upcoming');
    assert.equal((await read(list)).tournaments[0].status, 'upcoming');
  });

  await t.test('list orders live and upcoming by start, then history by end, breaking both ties by ID', async () => {
    now = new Date(startsAt);
    const times = [
      ['2027-01-10T12:00Z', startsAt], // ends exactly now
      [startsAt, endsAt],
      ['2027-01-10T14:00Z', '2027-01-10T15:00Z'],
      [endsAt, '2027-01-11T15:00Z'],
      ['2027-01-10T09:00Z', startsAt],
      [startsAt, '2027-01-11T18:00Z'],
      ['2027-01-10T14:00Z', endsAt],
    ];
    const ids = times.map((_, i) => `10000000-0000-4000-8000-00000000000${i}`);
    await database.insert(tournaments).values(times.map(([start, end], i) => ({
      ...input, id: ids[i], organizerId: organizer.id, startsAt: new Date(start), endsAt: new Date(end),
    })).reverse());
    const result = await read(list);
    assert.deepEqual(result.tournaments.map((row: TournamentSummary) => row.id), [
      ids[6], ids[1], ids[5], ids[3], ids[0], ids[4], ids[2],
    ]);
  });

  await t.test('signed-in reads and writes require a valid token for an existing account', async () => {
    const deleted = await account('deleted', 'manager');
    await database.delete(users).where(eq(users.id, deleted.id));
    for (const token of [undefined, 'invalid-token', deleted.token]) {
      for (const [method, path, body] of [
        ['GET', list, undefined], ['GET', detail(absent), undefined],
        ['POST', list, input], ['PATCH', detail(absent), { game: 'CS2' }],
      ] as const) {
        const response = await request(method, path, token, body);
        assert.equal(response.status, 401);
        assert.match(response.headers.get('www-authenticate') ?? '', /^Bearer/);
        assert.deepEqual(Object.keys(await response.json()), ['message']);
      }
    }
  });

  await t.test('players and admins can browse, and only the organizing manager can edit', async () => {
    const saved = await create();
    const path = detail(saved.id);
    for (const token of [player.token, admin.token]) {
      assert.deepEqual(await read(path, token), saved);
      for (const [method, target] of [['POST', list], ['PATCH', path]]) {
        const response = await request(method, target, token, input);
        assert.equal(response.status, 403);
        assert.deepEqual(await response.json(), { message: 'Manager access required.' });
      }
    }
    for (const target of [path, detail(absent)]) {
      const response = await request('PATCH', target, other.token, { endsAt: startsAt });
      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), missing);
    }
    assert.deepEqual(await read(path), saved);
  });

  await t.test('demotion takes effect on the existing token, including between lookup and write', async t => {
    const saved = await create();
    const path = detail(saved.id);
    t.mock.method(tournamentStore, 'findRole', async (id: string) => {
      const role = await store.findRole(id);
      await database.update(users).set({ role: 'player' }).where(eq(users.id, id));
      return role;
    }, { times: 1 });
    assert.equal((await request('PATCH', path, organizer.token, { name: 'Changed' })).status, 403);
    assert.equal((await request('POST', list, organizer.token, input)).status, 403);
    assert.equal((await request('PATCH', path, organizer.token, { game: 'CS2' })).status, 403);
    assert.deepEqual(await read(path, organizer.token), saved);
  });

  await t.test('invalid parameters, unsupported queries, and malformed or protected fields return 400', async () => {
    const saved = await create();
    const path = detail(saved.id);
    for (const [method, target, body] of [
      ['GET', list + '?status=completed', undefined],
      ['GET', detail('bad-id'), undefined],
      ['PATCH', detail('bad-id'), { name: 'Final' }],
      ['POST', list, { ...input, name: '  ' }],
      ['POST', list, { ...input, organizerId: other.id }],
      ['POST', list, { ...input, startsAt: '2027-01-11' }],
      ['PATCH', path, {}],
      ['PATCH', path, { game: 'CS2', status: 'completed' }],
      ['PATCH', path, { location: null }],
    ] as const) {
      const response = await request(method, target, organizer.token, body);
      assert.equal(response.status, 400);
      assert.equal(typeof (await response.json()).message, 'string');
    }
    assert.deepEqual(await read(path), saved);
  });

  await t.test('invalid date ranges, including edits to just one boundary, roll back the whole write', async () => {
    const saved = await create();
    const path = detail(saved.id);
    for (const [method, target, body] of [
      ['POST', list, { ...input, endsAt: startsAt }],
      ['PATCH', path, { startsAt: endsAt, endsAt: startsAt }],
      ['PATCH', path, { name: 'Changed', startsAt: endsAt }],
      ['PATCH', path, { game: 'CS2', endsAt: '2027-01-09T18:00:00Z' }],
    ] as const) {
      const response = await request(method, target, organizer.token, body);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), invalidRange);
    }
    assert.deepEqual(await read(path), saved);
    assert.equal((await read(list)).tournaments.length, 1);
  });

  await t.test('two individually valid boundary edits cannot commit an invalid interval together', async () => {
    const saved = await create();
    const path = detail(saved.id);
    const laterStart = '2027-01-10T17:30:00.000Z';
    const earlierEnd = '2027-01-10T17:00:00.000Z';
    const [startEdit, endEdit] = await Promise.all([
      request('PATCH', path, organizer.token, { startsAt: laterStart }),
      request('PATCH', path, organizer.token, { endsAt: earlierEnd }),
    ]);
    assert.deepEqual([startEdit.status, endEdit.status].sort(), [200, 400]);
    const expected = startEdit.ok ? { ...saved, startsAt: laterStart } : { ...saved, endsAt: earlierEnd };
    assert.deepEqual(await read(path), expected);
  });

  await t.test('unexpected storage errors return generic JSON', async t => {
    t.mock.method(tournamentStore, 'list', async () => { throw new Error('private storage error'); });
    t.mock.method(console, 'error', () => {});
    const response = await request('GET', list, player.token);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { message: 'An unexpected error occurred.' });
  });
});
