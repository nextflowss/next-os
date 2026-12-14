import { createHash, randomBytes } from 'node:crypto';
const supported = new Set(['google', 'microsoft', 'apple']);
const hash = token => createHash('sha256').update(token).digest('hex');
const invalid = () => ({ outcome: 'invalid' });
const lifetime = 8 * 60 * 60 * 1000;

// Internal boundary only. verifyCallback MUST complete OIDC code exchange and
// verify issuer, audience, signature, expiry, nonce, state and PKCE (as supported).
// Never pass request JSON as verified claims. There is no HTTP route in this module.
export function createStaffFederation({ providers, verifyCallback, store, now = Date.now }) {
  if (typeof verifyCallback !== 'function' || typeof store?.grantFederatedSession !== 'function') throw new TypeError('Verified callback and store required');
  const configured = new Map();
  for (const [provider, issuer] of Object.entries(providers ?? {})) {
    if (!supported.has(provider) || typeof issuer !== 'string') throw new TypeError('Unsupported provider');
    const u = new URL(issuer);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) throw new TypeError('HTTPS issuer required');
    configured.set(provider, issuer);
  }
  return {
    availableProviders: Object.freeze([...configured.keys()]),
    async complete(provider, callbackContext) {
      if (!configured.has(provider)) return invalid();
      let claims;
      try { claims = await verifyCallback(provider, callbackContext); } catch { return invalid(); }
      if (!claims || claims.issuer !== configured.get(provider) || typeof claims.subject !== 'string' ||
          claims.subject.length < 1 || claims.subject.length > 255 || /[\u0000-\u001f\u007f]/.test(claims.subject)) return invalid();
      // Do not use e-mail, domain, client-supplied roles or claims to create/link accounts.
      const token = randomBytes(32).toString('base64url');
      const expires = now() + lifetime;
      if (!await store.grantFederatedSession({ provider, issuer: claims.issuer, subject: claims.subject,
        tokenHash: hash(token), expires })) return invalid();
      return { outcome: 'ok', token, expires };
    },
  };
}

// For a real PostgreSQL driver. One statement locks the active binding and
// account during issuance. No arbitrary SQL, email matching or role promotion.
export const grantStatement = `INSERT INTO nextos_auth.session (token_hash, identity_id, credential_version, expires_at)
SELECT $4, i.id, i.credential_version, $5::timestamptz
FROM nextos_auth.federated_identity f JOIN nextos_auth.identity i ON i.id=f.identity_id
WHERE f.provider=$1 AND f.issuer=$2 AND f.subject=$3 AND f.enabled AND i.enabled
AND EXISTS (SELECT 1 FROM nextos_auth.membership m WHERE m.identity_id=i.id AND m.enabled)
FOR UPDATE OF f,i`;
export function postgresStaffFederation(pool) {
  return { async grantFederatedSession({ provider, issuer, subject, tokenHash, expires }) {
    const { rowCount } = await pool.query(grantStatement, [provider,issuer,subject,tokenHash,new Date(expires)]);
    return rowCount === 1;
  } };
}
