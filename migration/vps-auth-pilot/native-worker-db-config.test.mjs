import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeWorkerDbConfig} from './native-worker-db-config.mjs';

const role = 'nextos_calendar_worker';
const socketQuery = '?host=%2Frun%2Fnextos%2Fpostgres';
const base = `postgresql://${role}:test%40credential@localhost`;

test('Compose workers use the fixed Unix socket with a dedicated role and decoded password', () => {
  assert.deepEqual(nativeWorkerDbConfig(base + '/nextos' + socketQuery, role), {
    host: '/run/nextos/postgres', port: 5432, user: role,
    password: 'test@credential', database: 'nextos', ssl: false
  });
});

test('socket config rejects remote hosts, wrong roles, altered paths and unapproved query options', () => {
  for (const value of [
    base.replace('localhost', 'db') + '/nextos' + socketQuery,
    base.replace(role, 'nextos_owner') + '/nextos' + socketQuery,
    base + '/nextos?host=%2Ftmp',
    base + '/nextos' + socketQuery + '&host=another',
    base + '/nextos' + socketQuery + '&sslmode=disable',
    base + ':12345/nextos' + socketQuery,
    base + '/other' + socketQuery,
    base + '/nextos' + socketQuery + '#',
    base + '/nextos',
  ]) assert.throws(() => nativeWorkerDbConfig(value, role), /WORKER_DATABASE_INVALID/);
});

test('keeps existing isolated loopback QA URIs but disallows external destinations', () => {
  const value = base + ':15432/nextos_worker_qa';
  assert.deepEqual(nativeWorkerDbConfig(value, role), { connectionString: value });
  assert.throws(() => nativeWorkerDbConfig(value.replace('localhost', '192.0.2.10'), role), /WORKER_DATABASE_INVALID/);
  assert.throws(() => nativeWorkerDbConfig(value + '?', role), /WORKER_DATABASE_INVALID/);
});
