// Bounded original CRM marker. No general write gate, provider or external workflow.
import {createHmac} from 'node:crypto';
import {canAccessModule,canPerform} from '../../base44/shared/nextos-access.ts';

const marker='duplicidade_sinalizada';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const revision=v=>typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
export const crmDuplicateReceiptPrefix='native_crm_marker:';
export const crmDuplicateOperations=new Set(['get_crm_duplicate_marker','set_crm_duplicate_marker']);
export function validateCrmDuplicateIntent(body){
 const write=body?.operation==='set_crm_duplicate_marker';
 const fields=['operation','empresaId','id',...(write?['commandId','expectedRevision','value']:[])];
 if(!crmDuplicateOperations.has(body?.operation)||!id(body.empresaId)||!id(body.id)||
    Object.keys(body).length!==fields.length||Object.keys(body).some(k=>!fields.includes(k))||
    (write&&((typeof body.commandId!=='string'||!uuid.test(body.commandId))||!revision(body.expectedRevision)||typeof body.value!=='boolean')))
  fail(400,'INVALID_CRM_MARKER');
 return body;
}

export function validCrmMarkerAuthorization(value){
 return value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype&&
  Object.keys(value).length===4&&id(value.companyId)&&id(value.identityId)&&id(value.profileId)&&
  typeof value.profileDigest==='string'&&/^[a-f0-9]{64}$/.test(value.profileDigest)&&
  Object.keys(value).every(key=>['companyId','identityId','profileId','profileDigest'].includes(key));
}

export async function canUseCrmDuplicateMarker(db,scope,companyId,authorization){
 const actorId=scope.user.id;
 if(!authorization||authorization.companyId!==companyId||scope.company.id!==companyId||
    authorization.identityId!==actorId||authorization.profileId!==scope.profile.id)return false;
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(profile.papel!=='admin'||!canAccessModule(profile,'clientes')||!canPerform(profile,'update','Cliente'))return false;
 const gate=await db.query(`SELECT g.write_ready,encode(sha256(convert_to(p.payload::text,'UTF8')),'hex') AS digest
  FROM nextos_native.crm_gate g JOIN nextos_native.operational_profile p USING(company_id)
  WHERE g.company_id=$1 AND p.identity_id=$2 AND p.profile_id=$3`,[companyId,actorId,authorization.profileId]);
 return gate.rows.length===1&&gate.rows[0].write_ready===false&&gate.rows[0].digest===authorization.profileDigest;
}

export async function executeCrmDuplicateMarker({db,scope,body,key,authorization}){
 const companyId=body.empresaId,clientId=body.id,actorId=scope.user.id,write=body.operation==='set_crm_duplicate_marker';
 if(!await canUseCrmDuplicateMarker(db,scope,companyId,authorization))fail(403,'FORBIDDEN');
 const row=(await db.query(`SELECT payload,revision::text AS revision FROM nextos_native.client
   WHERE company_id=$1 AND client_id=$2`+(write?' FOR UPDATE':''),[companyId,clientId])).rows[0];
 if(!row)fail(404,'RECORD_NOT_FOUND');
 const c=row.payload;
 if(c?.id!==clientId||c.empresa_id!==companyId||!revision(row.revision)||
    (Object.hasOwn(c,marker)&&typeof c[marker]!=='boolean'))fail(503,'CRM_SCOPE_MISMATCH');
 if(c.arquivado===true)fail(404,'RECORD_NOT_FOUND');
 if(Object.hasOwn(c,'arquivado')&&c.arquivado!==false)fail(503,'CRM_SCOPE_MISMATCH');
 const listing=(await db.query(`SELECT display_name,person_type,status,archived
   FROM nextos_read_model.client_summary WHERE company_id=$1 AND client_id=$2`+(write?' FOR SHARE':''),[companyId,clientId])).rows[0];
 if(!listing||listing.display_name!==c.nome||listing.person_type!==c.tipo_pessoa||listing.status!==c.status||listing.archived!==false)
  fail(503,'CRM_PROJECTION_MISMATCH');
 const current=c[marker]===true;
 if(!write)return {clientId,value:current,revision:row.revision};
 const commandId=crmDuplicateReceiptPrefix+body.commandId;
 const fingerprint=createHmac('sha256',key).update(JSON.stringify(['native_crm_marker',companyId,actorId,clientId,body.expectedRevision,body.value])).digest('hex');
 const prior=(await db.query(`SELECT actor_id,action,client_id,fingerprint,revision::text
  FROM nextos_native.crm_lifecycle_command WHERE company_id=$1 AND command_id=$2`,[companyId,commandId])).rows[0];
 if(prior){
  if(prior.actor_id!==actorId||prior.action!=='update'||prior.client_id!==clientId||prior.fingerprint!==fingerprint||
     !revision(prior.revision)||Number(prior.revision)!==Number(body.expectedRevision)+1)fail(409,'CRM_MARKER_CONFLICT');
  // Report current state, never replace a newer list or editor with a stale retry.
  return {clientId,value:current,revision:row.revision,recordedRevision:prior.revision,replayed:true};
 }
 if(row.revision!==body.expectedRevision||Number(row.revision)===Number.MAX_SAFE_INTEGER)fail(409,'CRM_MARKER_STALE');
 if(current===body.value)fail(409,'CRM_MARKER_UNCHANGED');
 const written=await db.query(`UPDATE nextos_native.client
   SET payload=jsonb_set(payload,'{duplicidade_sinalizada}',to_jsonb($3::boolean)),revision=revision+1
   WHERE company_id=$1 AND client_id=$2 AND revision=$4::bigint RETURNING revision::text`,
  [companyId,clientId,body.value,row.revision]);
 const writtenRevision=written.rows[0]?.revision;
 if(written.rowCount!==1||!revision(writtenRevision)||Number(writtenRevision)!==Number(row.revision)+1)fail(503,'CRM_MARKER_UNCONFIRMED');
 const receipt=await db.query(`INSERT INTO nextos_native.crm_lifecycle_command
   (company_id,command_id,actor_id,action,client_id,fingerprint,revision) VALUES($1,$2,$3,'update',$4,$5,$6::bigint)`,
  [companyId,commandId,actorId,clientId,fingerprint,writtenRevision]);
 if(receipt.rowCount!==1)fail(503,'CRM_MARKER_UNCONFIRMED');
 return {clientId,value:body.value,revision:writtenRevision,recordedRevision:writtenRevision,replayed:false};
}
