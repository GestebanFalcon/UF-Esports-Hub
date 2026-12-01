import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, mock, test } from 'node:test';
import type { Server } from 'node:http';
import { matchPaths, type MatchResponse } from '@uf-esports-hub/shared';

process.env.DATABASE_URL = 'postgresql://unused:unused@localhost/unused';
process.env.JWT_SECRET = 'test-only-signing-secret-with-at-least-32-bytes';
const { app } = await import('../src/app.js');
const { matchStore } = await import('../src/routes/matches/store.js');
const { pool } = await import('../src/db/index.js');
const { createAccessToken } = await import('../src/auth/tokens.js');
const { MatchConflictError } = await import('../src/routes/matches/index.js');

const userId = '11111111-1111-4111-8111-111111111111';
const match: MatchResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  teamId: '33333333-3333-4333-8333-333333333333',
  opponent: 'Seminoles',
  scheduledAt: '2026-12-08T20:00:00.000Z',
  location: 'Online',
  notes: '',
  status: 'scheduled',
  result: null,
};
const input = {
  teamId: match.teamId,
  opponent: match.opponent,
  scheduledAt: match.scheduledAt,
  location: match.location,
  notes: match.notes,
};
const scores = { teamScore: 2, opponentScore: 1 };
const completed: MatchResponse = { ...match, status: 'completed', result: scores };
const token = (await createAccessToken(userId)).accessToken;
let server: Server;
let baseUrl: string;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

beforeEach(() => {
  mock.restoreAll();
  mock.method(matchStore, 'findIdentity', async id => ({ id, role: 'manager' as const }));
  mock.method(matchStore, 'list', async () => [match]);
  mock.method(matchStore, 'detail', async () => match);
  mock.method(matchStore, 'create', async () => match);
  mock.method(matchStore, 'update', async () => ({ kind: 'ok' as const, match }));
  mock.method(matchStore, 'delete', async () => 'deleted' as const);
  mock.method(matchStore, 'putResult', async () => ({ kind: 'ok' as const, match: completed }));
  mock.method(matchStore, 'clearResult', async () => ({ kind: 'ok' as const, match }));
});

after(async () => {
  mock.restoreAll();
  await new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
  await pool.end();
});

async function request(method: string, path: string, body?: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('calendar, scheduling, and result routes are mounted behind authentication', async () => {
  assert.equal((await fetch(`${baseUrl}${matchPaths.list}`)).status, 401);
  const query = '?from=2026-12-01T00%3A00%3A00Z&to=2026-12-31T00%3A00%3A00Z';
  for (const [method, path, body, status, expected] of [
    ['GET', `${matchPaths.list}${query}`, undefined, 200, { matches: [match] }],
    ['GET', matchPaths.detail(match.id), undefined, 200, match],
    ['POST', matchPaths.list, input, 201, match],
    ['PATCH', matchPaths.detail(match.id), { notes: 'Edited' }, 200, match],
    ['PUT', matchPaths.result(match.id), scores, 200, completed],
    ['DELETE', matchPaths.result(match.id), undefined, 200, match],
    ['DELETE', matchPaths.detail(match.id), undefined, 204, undefined],
  ] as const) {
    const response = await request(method, path, body);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (status === 201) assert.equal(response.headers.get('location'), matchPaths.detail(match.id));
    if (status === 204) assert.equal(await response.text(), '');
    else assert.deepEqual(await response.json(), expected);
  }
});

test('storage failures return generic JSON errors without leaking database details', async () => {
  mock.method(console, 'error', () => {});
  const databaseFailure = async () => { throw new Error('private database query and credentials'); };
  for (const method of ['list', 'detail', 'create', 'update', 'delete', 'putResult', 'clearResult'] as const) {
    mock.method(matchStore, method, databaseFailure);
  }
  for (const [method, path, body] of [
    ['GET', `${matchPaths.list}?from=2026-12-01T00%3A00%3A00Z&to=2026-12-31T00%3A00%3A00Z`, undefined],
    ['GET', matchPaths.detail(match.id), undefined],
    ['POST', matchPaths.list, input],
    ['PATCH', matchPaths.detail(match.id), { notes: 'Edited' }],
    ['PUT', matchPaths.result(match.id), scores],
    ['DELETE', matchPaths.result(match.id), undefined],
    ['DELETE', matchPaths.detail(match.id), undefined],
  ] as const) {
    const response = await request(method, path, body);
    assert.equal(response.status, 500);
    const json = await response.json();
    assert.deepEqual(Object.keys(json), ['message']);
    assert.doesNotMatch(json.message, /private|database|query|credentials/);
  }
});

test('a creation foreign key conflict returns a generic resource conflict', async () => {
  mock.method(matchStore, 'create', async () => { throw new MatchConflictError(); });
  const response = await request('POST', matchPaths.list, input);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { message: 'Team changed during match creation.' });
});
