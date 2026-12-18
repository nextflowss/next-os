import {createHmac} from 'node:crypto';

const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(value);
const namePattern=/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const maxRevision=2147483647;
const fail=(status,code)=>Object.assign(new Error(code),{status,code});

export function normalizeStaffDisplayEdit(body){
 if(!identifier(body?.profileId)||!Number.isInteger(body.expectedRevision)||
    body.expectedRevision<0||body.expectedRevision>=maxRevision||
    typeof body.displayName!=='string'||body.displayName.length>240||
    Object.keys(body).some(key=>!['operation','empresaId','profileId','expectedRevision','displayName'].includes(key)))
  throw fail(400,'NATIVE_DISPLAY_INVALID');
 const displayName=body.displayName.normalize('NFC').trim();
 if(!displayName||[...displayName].length>120||namePattern.test(displayName))
  throw fail(400,'NATIVE_DISPLAY_INVALID');
 return {...body,displayName};
}

// If the opt-in storage is unavailable, preserve original roster readings.
// A failed SELECT must be recovered inside the existing database transaction.
export async function readStaffDisplayNames(db,company,profiles){
 if(profiles.length===0)return new Map();
 await db.query('SAVEPOINT nextos_staff_display_read');
 try{
  const {rows}=await db.query(`SELECT DISTINCT ON (r.profile_id) r.profile_id AS "profileId",r.revision,r.display_name AS "displayName"
   FROM nextos_native.staff_display_revision r
   JOIN nextos_native.staff_display_event e USING(company_id,profile_id,revision)
   WHERE r.company_id=$1 AND r.profile_id=ANY($2::text[]) ORDER BY r.profile_id,r.revision DESC`,[company,profiles]);
  const result=new Map(rows.map(row=>{
   if(!profiles.includes(row.profileId)||!Number.isInteger(row.revision)||row.revision<1
     ||typeof row.displayName!=='string'||!row.displayName||namePattern.test(row.displayName))throw fail(503,'NATIVE_DISPLAY_UNAVAILABLE');
   return [row.profileId,row];
  }));
  await db.query('RELEASE SAVEPOINT nextos_staff_display_read');
  return result;
 }catch{
  await db.query('ROLLBACK TO SAVEPOINT nextos_staff_display_read');
  await db.query('RELEASE SAVEPOINT nextos_staff_display_read');
  return null;
 }
}

// Called only inside the serializable operational transaction after the actor
// was authorized on the selected company. Neither target choice nor profile data
// is copied from the request except for the exact profile id.
export async function appendStaffDisplayEdit(db,body,{actorId,key}){
 const {empresaId,profileId,displayName,expectedRevision}=body;
 const target=await db.query(`SELECT 1 FROM nextos_native.operational_profile p
  JOIN nextos_auth.identity i ON i.id=p.identity_id AND i.enabled
  JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id AND m.enabled
  WHERE p.company_id=$1 AND p.profile_id=$2 AND p.payload->'arquivado'='false'::jsonb
   AND p.payload->>'status'='ativo' AND p.payload->>'email_normalizado'=i.email
   AND p.payload->>'papel'=CASE m.role WHEN 'operations' THEN 'producao' WHEN 'commercial' THEN 'comercial' WHEN 'finance' THEN 'financeiro' END`,
 [empresaId,profileId]);
 if(target.rows.length!==1)throw fail(404,'NATIVE_DISPLAY_TARGET_NOT_FOUND');
 const revision=expectedRevision+1;
 const saved=await db.query(`INSERT INTO nextos_native.staff_display_revision(company_id,profile_id,revision,display_name)
   SELECT $1,$2,$3,$4 WHERE COALESCE((SELECT MAX(r.revision) FROM nextos_native.staff_display_revision r
    WHERE r.company_id=$1 AND r.profile_id=$2),0)=$5
   ON CONFLICT(company_id,profile_id,revision) DO NOTHING RETURNING revision`,[empresaId,profileId,revision,displayName,expectedRevision]);
 if(saved.rows.length!==1||saved.rows[0].revision!==revision)throw fail(409,'NATIVE_DISPLAY_STALE');
 const actorRef=createHmac('sha256',key).update(JSON.stringify(['staff_display',empresaId,actorId])).digest('hex');
 // This durable event and the displayed value are committed together. The
 // audit role never needs to store the name or an OAuth/session credential.
 const audit=await db.query(`INSERT INTO nextos_native.staff_display_event(company_id,profile_id,revision,actor_ref)
  VALUES($1,$2,$3,$4) RETURNING revision`,[empresaId,profileId,revision,actorRef]);
 if(audit.rows.length!==1||audit.rows[0].revision!==revision)throw fail(503,'NATIVE_DISPLAY_AUDIT_UNCONFIRMED');
 return {profileId,displayName,displayNameRevision:revision};
}
