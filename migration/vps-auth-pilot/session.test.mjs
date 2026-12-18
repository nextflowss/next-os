import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionService, hashPassword } from './session.mjs';
import { postgresStore } from './postgres.mjs';

test('isolated auth service: enrolment, tenant boundary, revocation and expiry', async () => {
  const password = 'Synthetic-only example password';
  const id = { id: 'user-fixture', enabled: true, passwordHash: await hashPassword(password), version: 1 };
  const sessions = new Map();
  let member = true;
  let clock = Date.now();
  const store = {
    async findIdentity(email) { return email === 'fixture@example.invalid' ? id : null; },
    async createSession(token, identityId, expectedHash, expires) {
      if (!id.enabled || expectedHash !== id.passwordHash || identityId !== id.id) return false;
      sessions.set(token, { expires, version: id.version }); return true;
    },
    async findAccess(hash, companyId, now) {
      const record = sessions.get(hash);
      if (record?.expires > now && id.enabled && id.version === record.version && member && companyId === 'company-a') {
        return { userId: id.id, companyId, role: 'operations' };
      }
      return null;
    },
    async revokeSession(hash) { sessions.delete(hash); }
  };
  const api = await createSessionService({ store, now: () => clock });
  const signIn = () => api.signIn('Fixture@example.invalid', password);
  assert.deepEqual(await api.signIn('missing@example.invalid', password), {outcome:'invalid'});
  assert.deepEqual(await api.signIn('Fixture@example.invalid', 'Synthetic incorrect password'), {outcome:'invalid'});
  const first = await signIn();
  assert.equal(first.outcome, 'ok');
  assert.equal(sessions.has(first.token), false);
  assert.equal(sessions.has(createHash('sha256').update(first.token).digest('hex')), true);
  assert.deepEqual(await api.getAccess(first.token, 'company-a'), {userId:id.id, companyId:'company-a', role:'operations'});
  assert.equal(await api.getAccess(first.token, 'company-b'), null);
  member = false;
  assert.equal(await api.getAccess(first.token, 'company-a'), null);
  member = true;
  await api.signOut(first.token);
  assert.equal(await api.getAccess(first.token, 'company-a'), null);
  const second = await signIn();
  id.version++;
  assert.equal(await api.getAccess(second.token, 'company-a'), null);
  const third = await signIn();
  clock = third.expires;
  assert.equal(await api.getAccess(third.token, 'company-a'), null);
  id.enabled = false;
  assert.deepEqual(await signIn(), {outcome:'invalid'});
});

test('PostgreSQL adapter supplies values separately, never returns credentials on session read', async () => {
  const calls = [];
  const store = postgresStore({ async query(...args) { calls.push(args); return {rows:[], rowCount:0}; } });
  assert.equal(await store.findIdentity('fixture@example.invalid'), null);
  assert.equal(await store.createSession('a'.repeat(64), 'id', 'expected', 1234), false);
  assert.equal(await store.findAccess('a'.repeat(64), 'tenant-fixture', 1234), null);
  await store.revokeSession('a'.repeat(64));
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0][1], ['fixture@example.invalid']);
  assert.equal(calls[2][1][1], 'tenant-fixture');
  assert.match(calls[2][0], /m\.company_id = \$2 AND m\.enabled/);
  assert.match(calls[2][0], /s\.credential_version = i\.credential_version/);
  assert.doesNotMatch(calls[2][0], /password_hash/);
});
