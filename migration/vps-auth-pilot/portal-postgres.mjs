import { createHash } from 'node:crypto';
const digest = link => createHash('sha256').update(link).digest('hex');
export const statements = Object.freeze({
  scope: `SELECT company_id AS "empresaId", client_id AS "clientId", scope_type AS "scopeType", scope_id AS "scopeId",
    pin_hash AS "pinHash", pin_version AS "pinUpdatedAt", link_hash AS "linkHash"
    FROM nextos_portal_pilot.eligible_link
    WHERE link_hash=$1`,
  sessionScope: `SELECT a.company_id AS "empresaId",a.client_id AS "clientId",
    a.scope_type AS "scopeType",a.scope_id AS "scopeId",a.pin_version AS "pinUpdatedAt",a.link_hash AS "linkHash"
    FROM nextos_portal_pilot.portal_session s JOIN nextos_portal_pilot.eligible_link a
    ON a.link_hash=s.link_hash AND a.pin_version=s.pin_version
    WHERE s.session_hash=$1 AND s.link_hash=$2 AND s.expires_at>now()`,
  issueSession: `INSERT INTO nextos_portal_pilot.portal_session (session_hash,link_hash,pin_version,expires_at)
    SELECT $1,link_hash,pin_version,LEAST(expires_at,now()+($4::integer * interval '1 second'))
    FROM nextos_portal_pilot.eligible_link
    WHERE link_hash=$2 AND pin_version=$3::uuid
    RETURNING session_hash`,
  revokeSession: `DELETE FROM nextos_portal_pilot.portal_session WHERE session_hash=$1`,
  file: `SELECT f.object_id AS "objectId"
    FROM nextos_portal_pilot.eligible_link a JOIN nextos_portal_pilot.file_binding f
    USING(link_hash,company_id,client_id,scope_type,scope_id)
    WHERE a.link_hash=$1 AND a.company_id=$2 AND a.client_id=$3 AND a.scope_type=$4 AND a.scope_id=$5
      AND a.pin_version=$6::uuid
      AND f.audience='client' AND f.approved`,
  versions: `SELECT f.version_id::text AS "versionId",f.source_version AS "sourceVersion",f.object_id AS "objectId", f.approved_at AS "approvedAt"
    FROM nextos_portal_pilot.eligible_link a JOIN nextos_portal_pilot.approved_client_pdf_version f
    USING(link_hash,company_id,client_id,scope_type,scope_id)
    WHERE a.link_hash=$1 AND a.company_id=$2 AND a.client_id=$3 AND a.scope_type=$4 AND a.scope_id=$5
      AND a.pin_version=$6::uuid AND f.revoked_at IS NULL AND ($7::uuid IS NULL OR f.version_id=$7::uuid)
    ORDER BY f.approved_at DESC,f.version_id LIMIT 101`,
  contract: `SELECT d.document_id AS "documentId",d.version,d.document_hash AS "documentHash",d.object_id AS "contractObject",
    r.accepted_at AS "acceptedAt",r.object_id AS "receiptObject"
    FROM nextos_portal_pilot.eligible_link a
    JOIN nextos_portal_pilot.contract_snapshot d USING(link_hash,company_id,client_id,scope_type,scope_id)
    LEFT JOIN nextos_portal_pilot.contract_receipt r USING(document_id,version,document_hash)
    WHERE a.link_hash=$1 AND a.company_id=$2 AND a.client_id=$3 AND a.scope_type=$4 AND a.scope_id=$5
      AND a.pin_version=$6::uuid AND d.state='issued' AND ($7::text IS NULL OR d.document_id=$7)`,
  attempt: `INSERT INTO nextos_portal_pilot.pin_attempt AS p (link_hash)
    SELECT link_hash FROM nextos_portal_pilot.eligible_link
    WHERE link_hash=$1
    ON CONFLICT (link_hash) DO UPDATE SET
      attempted=CASE WHEN p.window_start<=now()-interval '15 minutes' THEN 1 ELSE p.attempted+1 END,
      window_start=CASE WHEN p.window_start<=now()-interval '15 minutes' THEN now() ELSE p.window_start END
    WHERE p.window_start<=now()-interval '15 minutes' OR p.attempted<5
    RETURNING attempted`,
});
export function postgresPortal(pool, readPrivatePdf, {approvedVersions=false}={}) {
  function readScope(scope,kind,document){
    const {linkHash,empresaId,clientId,scopeType,scopeId}=scope;
    return {linkHash,empresaId,clientId,scopeType,scopeId,kind,...(document?
      {documentId:document.documentId,version:document.version,documentHash:document.documentHash}:{})};
  }
  async function versionRows(scope,versionId=null){
    const {rows}=await pool.query(statements.versions,[scope.linkHash,scope.empresaId,scope.clientId,scope.scopeType,scope.scopeId,scope.pinUpdatedAt,versionId]);
    return rows.length<=100?rows:[];
  }
  async function contractRow(scope,documentId){
    const {rows}=await pool.query(statements.contract,[scope.linkHash,scope.empresaId,scope.clientId,scope.scopeType,scope.scopeId,scope.pinUpdatedAt,documentId]);
    return rows.length===1?rows[0]:null;
  }
  return {
    repository: {
      ...(approvedVersions?{async listApprovedClientPdfVersions(scope){
        return (await versionRows(scope)).map(({versionId,approvedAt})=>({id:versionId,approvedAt}));
      }}:{}),
      async createSession(hash,link,scope,ttlSeconds) {
        const {rows}=await pool.query(statements.issueSession,[hash,digest(link),scope.pinUpdatedAt,ttlSeconds]);
        return rows.length===1;
      },
      async scopeForSession(hash,link) {
        const {rows}=await pool.query(statements.sessionScope,[hash,digest(link)]);
        return rows[0]??null;
      },
      async revokeSession(hash) {
        await pool.query(statements.revokeSession,[hash]);
      },
      async activeScope(link) {
        const {rows}=await pool.query(statements.scope,[digest(link)]);
        const row=rows[0];
        if(!row || !['cycle','project'].includes(row.scopeType) || !row.scopeId) return null;
        // Reuse the signed session field without treating project IDs as cycle IDs.
        const cycleId=digest(JSON.stringify(['nextos-portal-scope-v1',row.empresaId,row.clientId,row.scopeType,row.scopeId]));
        return {...row,cycleId};
      },
      async currentContract(scope) {
        const row=await contractRow(scope,null);
        return row?{documentId:row.documentId,version:row.version,accepted:row.acceptedAt!==null,receiptAvailable:Boolean(row.receiptObject)}:null;
      },
      async contractPdf(scope,documentId,kind) {
        const row=await contractRow(scope,documentId);
        const objectId=kind==='receipt'?row?.receiptObject:kind==='contract'?row?.contractObject:null;
        return objectId?readPrivatePdf(objectId,readScope(scope,kind,row)):null;
      },
      async hasApprovedClientPdf(scope) {
        const {rows}=await pool.query(statements.file,[scope.linkHash,scope.empresaId,scope.clientId,scope.scopeType,scope.scopeId,scope.pinUpdatedAt]);
        return rows.length===1;
      },
      async approvedClientPdf(scope,versionId) {
        if(approvedVersions){
          if(typeof versionId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(versionId))return null;
          const rows=await versionRows(scope,versionId);
          if(rows.length!==1||rows[0].versionId!==versionId)return null;
          return readPrivatePdf(rows[0].objectId,{...readScope(scope,'client'),version:rows[0].sourceVersion});
        }
        if(versionId!==undefined)return null;
        const {rows}=await pool.query(statements.file,[scope.linkHash,scope.empresaId,scope.clientId,scope.scopeType,scope.scopeId,scope.pinUpdatedAt]);
        return rows.length===1 ? readPrivatePdf(rows[0].objectId,readScope(scope,'client')) : null;
      },
    },
    async admitPinAttempt(link) {
      const {rows}=await pool.query(statements.attempt,[digest(link)]);
      return rows.length===1;
    },
  };
}
