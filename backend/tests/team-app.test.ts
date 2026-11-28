import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, mock, test } from 'node:test';
import type { Server } from 'node:http';
import { teamPaths } from '@uf-esports-hub/shared';

process.env.DATABASE_URL = 'postgresql://unused:unused@localhost/unused';
process.env.JWT_SECRET = 'test-only-signing-secret-with-at-least-32-bytes';
const { app } = await import('../src/app.js');
const { teamStore } = await import('../src/routes/teams/store.js');
const { pool } = await import('../src/db/index.js');
const { createAccessToken } = await import('../src/auth/tokens.js');
const userId = '11111111-1111-4111-8111-111111111111';
const team = {
  id: '22222222-2222-4222-8222-222222222222', managerId: userId,
  name: 'Gators', game: 'Valorant', description: '',
};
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
  mock.method(teamStore, 'findIdentity', async id => ({ id, role: null }));
  mock.method(teamStore, 'list', async () => [team]);
  mock.method(teamStore, 'detail', async id => id === team.id ? team : null);
  mock.method(teamStore, 'create', async () => assert.fail('Write without role integration'));
  mock.method(teamStore, 'update', async () => assert.fail('Write without role integration'));
});

after(async () => {
  mock.restoreAll();
  await new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
  await pool.end();
});

test('team endpoints are mounted behind real authentication', async () => {
  const unauthorized = await fetch(`${baseUrl}${teamPaths.list}`);
  assert.equal(unauthorized.status, 401);
  const headers = { Authorization: `Bearer ${token}` };
  const response = await fetch(`${baseUrl}${teamPaths.list}`, { headers });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { teams: [team] });
  assert.deepEqual(await (await fetch(`${baseUrl}${teamPaths.detail(team.id)}`, { headers })).json(), team);
});

test('mounted writes remain forbidden until trusted manager roles are integrated', async () => {
  for (const [method, path, body] of [
    ['POST', teamPaths.list, { name: 'New', game: 'Valorant', description: '' }],
    ['PATCH', teamPaths.detail(team.id), { name: 'New' }],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Role': 'manager' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { message: 'Manager access required.' });
  }
});

test('mounted routes reject a valid token for a deleted account', async () => {
  mock.method(teamStore, 'findIdentity', async () => null);
  const response = await fetch(`${baseUrl}${teamPaths.list}`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { message: 'User no longer exists.' });
});
