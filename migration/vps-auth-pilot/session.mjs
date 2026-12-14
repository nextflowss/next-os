import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
const kdf = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const lifetime = 8 * 60 * 60 * 1000;
const digest = token => createHash('sha256').update(token).digest('hex');
const acceptable = value => typeof value === 'string' && Buffer.byteLength(value) >= 14 && Buffer.byteLength(value) <= 256;
export async function hashPassword(password) {
  if (!acceptable(password)) throw new TypeError('Invalid password length');
  const salt = randomBytes(16);
  return `scrypt.v1.${salt.toString('hex')}.${(await derive(password, salt, 32, kdf)).toString('hex')}`;
}
async function matches(password, stored) {
  const parsed = /^scrypt\.v1\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(stored);
  if (!parsed) return false;
  return timingSafeEqual(await derive(password, Buffer.from(parsed[1], 'hex'), 32, kdf), Buffer.from(parsed[2], 'hex'));
}
export async function createSessionService({ store, now = Date.now }) {
  const dummy = await hashPassword(randomBytes(24).toString('hex'));
  let activeDerivations = 0;
  return {
    async signIn(email, password) {
      if (typeof email !== 'string' || email.length > 254 || !acceptable(password)) return { outcome: 'invalid' };
      if (activeDerivations >= 2) return { outcome: 'busy' };
      activeDerivations++;
      try {
        const identity = await store.findIdentity(email.trim().toLowerCase());
        const valid = await matches(password, identity?.passwordHash || dummy);
        if (!valid || identity?.enabled !== true) return { outcome: 'invalid' };
        const token = randomBytes(32).toString('base64url');
        const expires = now() + lifetime;
        if (!await store.createSession(digest(token), identity.id, identity.passwordHash, expires)) return { outcome: 'invalid' };
        return { outcome: 'ok', token, expires };
      } finally { activeDerivations--; }
    },
    async getAccess(token, companyId) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      if (typeof companyId !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(companyId)) return null;
      return store.findAccess(digest(token), companyId, now());
    },
    async signOut(token) {
      if (typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)) await store.revokeSession(digest(token));
    },
  };
}
