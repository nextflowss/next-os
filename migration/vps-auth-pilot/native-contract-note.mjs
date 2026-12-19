// Release only the separately reviewed internal note on one existing contract.
import {createHmac} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {PLAN_MAX_MODULES,canPerform} from '../../base44/shared/nextos-access.ts';
import {cycleReleaseDatabase,cycleReleaseOrigin} from './native-cycle-release-policy.mjs';
export const contractNoteDatabase=cycleReleaseDatabase;
export const contractNoteOrigin=cycleReleaseOrigin;
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(value);
const revision=value=>typeof value==='string'&&/^[1-9][0-9]{0,18}$/.test(value)&&BigInt(value)<=9223372036854775807n;
const plain=value=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;
const note=value=>typeof value==='string'&&value.length<=16000&&!value.includes('\0')&&!/[\uD800-\uDFFF]/u.test(value);
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const prefix='native_contract_note:';
const rolescope=['companyId','identityId','profileId','contractId','profileDigest'];
export const contractNoteOperations=new Set(['get_contract_internal_note','update_contract_internal_note']);
export function validContractNoteNomination(value){
 return plain(value)&&Object.keys(value).length===rolescope.length&&rolescope.every(k=>Object.hasOwn(value,k))
  &&[value.companyId,value.identityId,value.profileId,value.contractId].every(id)
  &&typeof value.profileDigest==='string'&&/^[a-f0-9]{64}$/.test(value.profileDigest);
}
export function normalizeContractNote(body){
 const write=body?.operation==='update_contract_internal_note',fields=['operation','empresaId','id',...(write?['expectedRevision','commandId','note']:[])];
 if(!plain(body)||!contractNoteOperations.has(body.operation)||Object.keys(body).length!==fields.length||
  !fields.every(k=>Object.hasOwn(body,k))||!id(body.empresaId)||!id(body.id)||
  (write&&(!note(body.note)||!revision(body.expectedRevision)||typeof body.commandId!=='string'||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.commandId))))
  fail(400,'INVALID_CONTRACT_NOTE_REQUEST');
}
export async function runContractNote({db,scope,body,key,authorization,signed=false}){
 if(authorization===undefined)fail(503,'CONTRACT_NOTE_UNAVAILABLE');
 const company=body.empresaId,actor=scope.user.id,contract=body.id,write=body.operation==='update_contract_internal_note';
 // Only the authoritative workspace row may supply the plan. Bind that
 // decision to every SQL fence, not only the preceding staff-session lookup.
 const plan=scope.company.plano;
 const profile={...scope.profile,empresa_plano:plan,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(!validContractNoteNomination(authorization)||authorization.companyId!==company||scope.company.id!==company||
  authorization.identityId!==actor||authorization.profileId!==profile.id||authorization.contractId!==contract||
  typeof plan!=='string'||!Object.hasOwn(PLAN_MAX_MODULES,plan)||profile.papel!=='admin'||!canPerform(profile,'update','Contrato'))fail(403,'FORBIDDEN');
 const fence=`SELECT 1 FROM nextos_native.module_lifecycle_gate g JOIN nextos_native.operational_profile p USING(company_id)
   JOIN nextos_native.operational_company c USING(company_id)
   JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id
   JOIN nextos_auth.identity i ON i.id=m.identity_id
   WHERE c.read_ready AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
     AND m.enabled AND i.enabled AND m.role='admin' AND i.email=p.payload->>'email_normalizado'
     AND g.company_id=$1 AND g.resource='Contrato' AND NOT g.write_ready
     AND p.identity_id=$2 AND p.profile_id=$3 AND encode(sha256(convert_to(p.payload::text,'UTF8')),'hex')=$4
     AND c.payload->>'plano'=$5`;
 const args=[company,actor,profile.id,authorization.profileDigest,plan];
 if((await db.query(fence,args)).rows.length!==1)fail(503,'CONTRACT_NOTE_UNAVAILABLE');
 const {rows}=await db.query(`SELECT payload,revision::text AS revision FROM nextos_native.operational_record
   WHERE company_id=$1 AND resource='Contrato' AND record_id=$2${write?' FOR UPDATE':''}`,[company,contract]);
 if(rows.length!==1)fail(404,'RECORD_NOT_FOUND');
 const {payload,revision:version}=rows[0];
 if(!plain(payload)||payload.id!==contract||payload.empresa_id!==company||!id(payload.cliente_id)||
   payload.arquivado!==false||!['proposta','ativo','pausado'].includes(payload.status_contrato)||
   !revision(version)||!(payload.observacoes===null||payload.observacoes===undefined||note(payload.observacoes)))
   fail(409,'CONTRACT_NOTE_REVIEW_REQUIRED');
 if(signed){
  const {rows:clients}=await db.query(`SELECT 1 FROM nextos_native.client c JOIN nextos_read_model.client_summary s USING(company_id,client_id)
   WHERE c.company_id=$1 AND c.client_id=$2 AND c.payload->>'empresa_id'=$1 AND c.payload->>'id'=$2 AND NOT s.archived
    AND (NOT(c.payload ? 'arquivado') OR c.payload->'arquivado'='false'::jsonb)
    AND c.payload->>'nome'=s.display_name AND c.payload->>'tipo_pessoa'=s.person_type AND c.payload->>'status'=s.status`,[company,payload.cliente_id]);
  if(clients.length!==1)fail(409,'CONTRACT_NOTE_REVIEW_REQUIRED');
 }
 const snapshot=(text=payload.observacoes??'',value=version,flags={})=>({record:{id:contract,observacoes:text},revision:value,...flags});
 if(!write)return snapshot();
 const commandId=prefix+body.commandId;
 const fingerprint=createHmac('sha256',key).update(prefix+JSON.stringify([company,actor,contract,authorization.profileDigest,body.expectedRevision,body.note])).digest('hex');
 const receipt=(await db.query(`SELECT resource,record_id,actor_id,action,fingerprint FROM nextos_native.module_lifecycle_command
  WHERE company_id=$1 AND command_id=$2`,[company,commandId])).rows[0];
 if(receipt){
  if(receipt.resource!=='Contrato'||receipt.record_id!==contract||receipt.actor_id!==actor||receipt.action!=='update'||receipt.fingerprint!==fingerprint)
   fail(409,'COMMAND_REPLAY_CONFLICT');
  return snapshot(undefined,undefined,{auditRecorded:true,idempotentReplay:true});
 }
 if(version!==body.expectedRevision)fail(409,'CONTRACT_NOTE_REVISION_CHANGED');
 const changed=body.note!==(payload.observacoes??''),nextVersion=(BigInt(version)+BigInt(changed)).toString();
 if(!revision(nextVersion))fail(409,'CONTRACT_NOTE_REVIEW_REQUIRED');
 const event=await db.query(`INSERT INTO nextos_native.module_lifecycle_command
 (company_id,resource,record_id,command_id,actor_id,action,fingerprint,revision)
 SELECT $1,'Contrato',$6,$7,$2,'update',$8,$9::bigint WHERE EXISTS (${fence})
 ON CONFLICT (company_id,command_id) DO NOTHING`,[...args,contract,commandId,fingerprint,nextVersion]);
 if(event.rowCount!==1)fail(409,'CONTRACT_NOTE_AUTHORIZATION_CHANGED');
 if(changed){
  const delta={observacoes:body.note,updated_date:new Date().toISOString()};
  const updated=await db.query(`UPDATE nextos_native.operational_record SET payload=payload||$8::jsonb,revision=revision+1
     WHERE company_id=$1 AND resource='Contrato' AND record_id=$6 AND revision=$7::bigint AND EXISTS (${fence})
     RETURNING payload,revision::text AS revision`,[...args,contract,version,JSON.stringify(delta)]);
  if(updated.rowCount!==1||updated.rows[0].revision!==nextVersion||
   !isDeepStrictEqual(updated.rows[0].payload,{...payload,...delta}))fail(503,'CONTRACT_NOTE_UNCONFIRMED');
 }
 return snapshot(body.note,nextVersion,{auditRecorded:true,idempotentReplay:false});
}
