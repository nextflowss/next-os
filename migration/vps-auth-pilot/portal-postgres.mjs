import { createHash } from 'node:crypto';
const digest = link => createHash('sha256').update(link).digest('hex');
export const statements = Object.freeze({
  scope: `SELECT company_id AS "empresaId", client_id AS "clientId", scope_type AS "scopeType", scope_id AS "scopeId",
    pin_hash AS "pinHash", pin_version AS "pinUpdatedAt", link_hash AS "linkHash"
    FROM nextos_portal_pilot.access_link
    WHERE link_hash=$1 AND enabled AND expires_at>now()`,
  file: `SELECT f.object_id AS "objectId"
    FROM nextos_portal_pilot.access_link a JOIN nextos_portal_pilot.file_binding f
    USING(link_hash,company_id,client_id,scope_type,scope_id)
    WHERE a.link_hash=$1 AND a.company_id=$2 AND a.client_id=$3 AND a.scope_type=$4 AND a.scope_id=$5
      AND a.pin_version=$6::uuid AND a.enabled AND a.expires_at>now()
      AND f.audience='client' AND f.approved`,
  attempt: `INSERT INTO nextos_portal_pilot.pin_attempt AS p (link_hash)
    SELECT link_hash FROM nextos_portal_pilot.access_link
    WHERE link_hash=$1 AND enabled AND expires_at>now()
    ON CONFLICT (link_hash) DO UPDATE SET
      attempted=CASE WHEN p.window_start<=now()-interval '15 minutes' THEN 1 ELSE p.attempted+1 END,
      window_start=CASE WHEN p.window_start<=now()-interval '15 minutes' THEN now() ELSE p.window_start END
    WHERE p.window_start<=now()-interval '15 minutes' OR p.attempted<5
    RETURNING attempted`,
});
export function postgresPortal(pool, readPrivatePdf) {
  return {
    repository: {
      async activeScope(link) {
        const {rows}=await pool.query(statements.scope,[digest(link)]);
        const row=rows[0];
        if(!row || !['cycle','project'].includes(row.scopeType) || !row.scopeId) return null;
        // Reuse the signed session field without treating project IDs as cycle IDs.
        const cycleId=digest(JSON.stringify(['nextos-portal-scope-v1',row.empresaId,row.clientId,row.scopeType,row.scopeId]));
        return {...row,cycleId};
      },
      async approvedClientPdf(scope) {
        const {rows}=await pool.query(statements.file,[scope.linkHash,scope.empresaId,scope.clientId,scope.scopeType,scope.scopeId,scope.pinUpdatedAt]);
        return rows[0] ? readPrivatePdf(rows[0].objectId) : null;
      },
    },
    async admitPinAttempt(link) {
      const {rows}=await pool.query(statements.attempt,[digest(link)]);
      return rows.length===1;
    },
  };
}
