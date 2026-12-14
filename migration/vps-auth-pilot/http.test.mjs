import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { hashPassword, createSessionService } from './session.mjs';
import { createAuthHttpServer } from './http.mjs';
const origin = 'https://homolog.example.invalid';
const password = 'Synthetic-only example password';
async function setup(t, limit = 20) {
  let clock = Date.now();
  const identity = { id: 'fixture', enabled: true, passwordHash: await hashPassword(password), version: 1 };
  const records = new Map();
  let member = true;
  const service = await createSessionService({ now: () => clock, store: {
    async findIdentity(email) { return email === 'fixture@example.invalid' ? identity : null; },
    async createSession(hash, id, expected, expires) {
      if (!identity.enabled || id !== identity.id || expected !== identity.passwordHash) return false;
      records.set(hash, { expires, version: identity.version }); return true;
    },
    async findAccess(hash, company, time) {
      const r = records.get(hash);
      if (!r || r.expires <= time || r.version !== identity.version || !identity.enabled || !member || company !== 'company-a') return null;
      return { userId: identity.id, companyId: company, role: 'operations' };
    },
    async revokeSession(hash) { records.delete(hash); },
  }});
  const server = createAuthHttpServer({ sessions: service, origin, now: () => clock, maxAttempts: limit });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, options = {}) => fetch(base + path, options);
  const login = (options = {}) => call('/auth/login', { method:'POST', headers:{ origin, 'content-type':'application/json', ...options.headers }, body: JSON.stringify({ email:'fixture@example.invalid', password, ...options.data }) });
  const access = (cookie, company = 'company-a') => call('/auth/session?companyId=' + company, {headers:{cookie}});
  return { call, login, access, records, identity, dropMember: () => { member = false; }, advance: ms => { clock += ms; } };
}
test('HTTPS origin required; server never binds automatically', () => {
  assert.throws(() => createAuthHttpServer({ sessions:{}, origin:'http://localhost' }), /HTTPS/);
  assert.throws(() => createAuthHttpServer({ sessions:{}, origin }), /Session service/);
});
test('login cookie, hashed persistence, scope, no-store, logout and revoked replay', async t => {
  const a = await setup(t);
  const r = await a.login(); assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie');
  for (const flag of ['HttpOnly','Secure','SameSite=Strict','Path=/','Max-Age=28800']) assert.ok(cookie.includes(flag), flag);
  const raw = cookie.split(';')[0];
  const token = raw.split('=')[1];
  assert.equal(a.records.has(token), false);
  assert.equal(a.records.has(createHash('sha256').update(token).digest('hex')), true);
  assert.equal((await r.json()).token, undefined);
  const access = await a.access(raw); assert.equal(access.status, 200);
  assert.equal(access.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await access.json(), {userId:'fixture',companyId:'company-a',role:'operations'});
  assert.equal((await a.access(raw,'company-b')).status, 401);
  assert.equal((await a.access(raw+'; '+raw)).status, 401);
  assert.equal((await a.access(raw,'company-a&companyId=company-b')).status, 400);
  const logout = await a.call('/auth/logout',{method:'POST',headers:{origin,cookie:raw}});
  assert.equal(logout.status, 200); assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await a.access(raw)).status, 401);
});
test('invalid credentials indistinguishable; origin required for mutation; bounded login', async t => {
  const a = await setup(t, 2);
  assert.equal((await a.login({headers:{origin:'https://foreign.example.invalid'}})).status, 403);
  assert.equal((await a.call('/auth/logout',{method:'POST'})).status, 403);
  const unknown = await a.login({data:{email:'missing@example.invalid'}});
  const wrong = await a.login({data:{password:'Incorrect fixture password'}});
  assert.equal(unknown.status, 401); assert.equal(wrong.status, 401);
  assert.deepEqual(await unknown.json(), await wrong.json());
  assert.equal((await a.login()).status, 429);
  a.advance(60_001);
  assert.equal((await a.login()).status, 200);
});
test('credential change, membership removal and expiry invalidate access', async t => {
  const a = await setup(t);
  const cookie = async () => (await a.login()).headers.get('set-cookie').split(';')[0];
  const first = await cookie(); a.identity.version++;
  assert.equal((await a.access(first)).status, 401);
  const second = await cookie(); a.advance(8*60*60*1000);
  assert.equal((await a.access(second)).status, 401);
  const third = await cookie(); a.dropMember();
  assert.equal((await a.access(third)).status, 401);
});
test('malformed and oversized input rejected; no accidental application routes', async t => {
  const a = await setup(t);
  const post = (body,type) => a.call('/auth/login',{method:'POST',headers:{origin,'content-type':type},body});
  assert.equal((await post('{','application/json')).status, 400);
  assert.equal((await post('x'.repeat(5000),'application/json')).status, 413);
  assert.equal((await post('{}','text/plain')).status, 415);
  assert.equal((await a.call('/next-os')).status, 404);
});
test('re-login revokes old session; logout with bad origin cannot revoke', async t => {
  const a = await setup(t);
  const first = (await a.login()).headers.get('set-cookie').split(';')[0];
  const second = (await a.login({headers:{cookie:first}})).headers.get('set-cookie').split(';')[0];
  assert.equal((await a.access(first)).status, 401);
  assert.equal((await a.call('/auth/logout',{method:'POST',headers:{origin:'https://foreign.example.invalid',cookie:second}})).status, 403);
  assert.equal((await a.access(second)).status, 200);
});
