// pool must be a preconfigured PostgreSQL driver with parameterized query support.
export function postgresStore(pool) {
  return {
    async findIdentity(email) {
      const { rows } = await pool.query(
        'SELECT id, enabled, password_hash AS "passwordHash" FROM nextos_auth.identity WHERE email = $1', [email]);
      return rows[0] ?? null;
    },
    async createSession(hash, identityId, expectedPasswordHash, expires) {
      const { rowCount } = await pool.query(
        `INSERT INTO nextos_auth.session (token_hash, identity_id, credential_version, expires_at)
         SELECT $1, id, credential_version, $4::timestamptz FROM nextos_auth.identity
         WHERE id = $2 AND password_hash = $3 AND enabled`,
        [hash, identityId, expectedPasswordHash, new Date(expires)]);
      return rowCount === 1;
    },
    async findAccess(hash, companyId, now) {
      const { rows } = await pool.query(
        `SELECT i.id AS "userId", m.company_id AS "companyId", m.role
           FROM nextos_auth.session s
           JOIN nextos_auth.identity i ON i.id = s.identity_id AND i.enabled AND s.credential_version = i.credential_version
           JOIN nextos_auth.membership m ON m.identity_id = i.id AND m.company_id = $2 AND m.enabled
          WHERE s.token_hash = $1 AND s.expires_at > $3::timestamptz`, [hash, companyId, new Date(now)]);
      return rows[0] ?? null;
    },
    async revokeSession(hash) {
      await pool.query('DELETE FROM nextos_auth.session WHERE token_hash = $1', [hash]);
    },
  };
}
