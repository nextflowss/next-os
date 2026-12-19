// Original authorized-data Cliente lifecycle, canonical rows plus listing.
import {createHmac,randomUUID} from 'node:crypto';
import {canPerform} from '../../base44/shared/nextos-access.ts';
import {crmDuplicateReceiptPrefix} from './native-crm-duplicate-marker.mjs';
import {normalizeClientPatch,applyClientPatch} from './native-crm-editor.mjs';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const revision=value=>typeof value==='string'&&/^[1-9][0-9]{0,18}$/.test(value)&&BigInt(value)<=9223372036854775807n;
const archiveFields=new Set(['arquivado','arquivado_em','arquivado_por','motivo_arquivamento']);
export function normalizeCrmLifecycle(body){
 if(!plain(body)||body.resource!=='Cliente'||body.operation!=='command'||!id(body.empresaId)||
  !['create','update','archive','restore'].includes(body.action)||
  typeof body.commandId!=='string'||body.commandId.startsWith(crmDuplicateReceiptPrefix)||!/^[A-Za-z0-9:_-]{8,128}$/.test(body.commandId)||
  (body.action==='create'?body.id!==undefined:!id(body.id))||
  Object.keys(body).some(k=>!['resource','operation','action','empresaId','commandId','id','data','reason','origin','expectedRevision'].includes(k))||
  (Object.hasOwn(body,'expectedRevision')&&(body.action!=='update'||!revision(body.expectedRevision))))fail(400,'INVALID_CRM_COMMAND');
 const action=body.action,raw=body.data??{};let data={},reason='';
 if(!plain(raw))fail(400,'INVALID_CRM_PATCH');
 if(action==='archive'||action==='restore'){
  if(Object.keys(raw).some(k=>!archiveFields.has(k))||
   Object.hasOwn(raw,'arquivado')&&raw.arquivado!==(action==='archive'))fail(400,'INVALID_CRM_PATCH');
  // Legacy UI sends archive metadata. Never trust client actor/time.
  if(action==='archive')reason=body.reason??raw.motivo_arquivamento??'';
  else if(body.reason!==undefined&&body.reason!=='')fail(400,'INVALID_CRM_PATCH');
  if(typeof reason!=='string'||reason.length>500||reason.includes('\0'))fail(400,'INVALID_CRM_PATCH');
  reason=reason.trim();
 }else{
  if(body.reason!==undefined&&body.reason!=='')fail(400,'INVALID_CRM_PATCH');
  try{data=normalizeClientPatch(raw);}catch(e){fail(e.status??400,'INVALID_CRM_PATCH');}
 }
 return {...body,data,reason};
}
export async function prepareCrmLifecycle({db,scope,body,key,entities,lookupProfile,clientRevision}){
 const company=body.empresaId,actor=scope.user.id,action=body.action;
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(!canPerform(profile,action,'Cliente'))fail(403,'FORBIDDEN');
 const gate=await db.query(`SELECT g.write_ready FROM nextos_native.crm_gate g
  JOIN nextos_native.crm_write_grant w USING(company_id)
  JOIN nextos_read_model.staff_client_grant r ON r.company_id=w.company_id AND r.identity_id=w.identity_id
  WHERE g.company_id=$1 AND w.identity_id=$2`,[company,actor]);
 if(gate.rows.length!==1||gate.rows[0].write_ready!==true)fail(503,'CRM_NOT_READY');
 // Keep the original fingerprint for existing receipts and actions other than versioned updates.
 const identity=[company,actor,action,body.id??'',body.data,body.reason];
 if(body.expectedRevision!==undefined)identity.push(body.expectedRevision);
 const fingerprint=createHmac('sha256',key).update('crm-lifecycle\0'+JSON.stringify(identity)).digest('hex');
 const prior=(await db.query('SELECT actor_id,action,client_id,fingerprint,revision::text FROM nextos_native.crm_lifecycle_command WHERE company_id=$1 AND command_id=$2',[company,body.commandId])).rows[0];
 if(prior&&(prior.actor_id!==actor||prior.action!==action||prior.fingerprint!==fingerprint||action!=='create'&&prior.client_id!==body.id))fail(409,'COMMAND_REPLAY_CONFLICT');
 // A legacy receipt may be retried but a new update without its original snapshot may not write.
 if(!prior&&action==='update'&&body.expectedRevision===undefined)fail(409,'CRM_VERSION_REQUIRED');
 let written=null,event=false,rejection=null;
 const getProfile=entities.UsuarioAcesso.get;
 entities.UsuarioAcesso.get=async profileId=>{
  const own=await getProfile(profileId);if(own)return own;
  if(!body.id||!id(profileId))return null;
  const {rows}=await db.query("SELECT payload->>'responsavel_interno_id' AS owner FROM nextos_native.client WHERE company_id=$1 AND client_id=$2",[company,body.id]);
  return rows.length===1&&rows[0].owner===profileId?lookupProfile(profileId):null;
 };
 const save=async(clientId,patch,creating)=>{
  if(prior||written||!id(clientId)||!plain(patch)||creating!==(action==='create'))fail(409,'CRM_COMMAND_CONFLICT');
  const current=creating?null:(await db.query('SELECT payload,revision::text FROM nextos_native.client WHERE company_id=$1 AND client_id=$2 FOR UPDATE',[company,clientId])).rows[0];
  if(!creating&&(!current||clientId!==body.id))fail(404,'RECORD_NOT_FOUND');
  if(current&&(current.payload.id!==clientId||current.payload.empresa_id!==company))fail(503,'CRM_SCOPE_MISMATCH');
  if(action==='update'&&current.revision!==body.expectedRevision)fail(409,'CRM_VERSION_CONFLICT');
  const archived=current?.payload.arquivado===true;
  if(action==='update'&&archived||action==='archive'&&archived||action==='restore'&&!archived)fail(409,'CRM_STATE_CHANGED');
  const now=new Date().toISOString();
  let row={...(creating?{tipo_pessoa:'pf',status:'lead',origem:'cadastro_manual',arquivado:false,created_date:now,created_by:actor}:current.payload),...patch,id:clientId,empresa_id:company,updated_date:now};
  if(action==='create'||action==='update'){
   try{
    const base=creating?{tipo_pessoa:'pf',status:'lead',arquivado:false}:current.payload;
    const validated=applyClientPatch(base,body.data);
    row={...row,...Object.fromEntries(Object.keys(body.data).map(k=>[k,validated[k]]))};
   }catch(e){fail(e.status??422,'CRM_DATA_INCOMPLETE');}
  }
  const result=creating?await db.query('INSERT INTO nextos_native.client(company_id,client_id,payload) VALUES($1,$2,$3::jsonb) RETURNING payload,revision::text',[company,clientId,JSON.stringify(row)]):
   await db.query('UPDATE nextos_native.client SET payload=$3::jsonb,revision=revision+1 WHERE company_id=$1 AND client_id=$2 AND revision=$4::bigint RETURNING payload,revision::text',[company,clientId,JSON.stringify(row),current.revision]);
  if(result.rowCount!==1)fail(503,'CRM_WRITE_UNCONFIRMED');
  const summary=creating?await db.query('INSERT INTO nextos_read_model.client_summary(company_id,client_id,display_name,person_type,status,archived) VALUES($1,$2,$3,$4,$5,$6)',[company,clientId,row.nome,row.tipo_pessoa,row.status,row.arquivado===true]):
   await db.query(`UPDATE nextos_read_model.client_summary SET display_name=$3,person_type=$4,status=$5,archived=$6
    WHERE company_id=$1 AND client_id=$2 AND display_name=$7 AND person_type=$8 AND status=$9 AND archived=$10`,
   [company,clientId,row.nome,row.tipo_pessoa,row.status,row.arquivado===true,current.payload.nome,current.payload.tipo_pessoa,current.payload.status,archived]);
  if(summary.rowCount!==1)fail(503,'CRM_PROJECTION_MISMATCH');
  written=result.rows[0];return written.payload;
 };
 const guarded=async(...args)=>{try{return await save(...args);}catch(e){rejection=e;throw e;}};
 entities.Cliente.create=patch=>guarded(randomUUID(),patch,true);
 entities.Cliente.update=(clientId,patch)=>guarded(clientId,patch,false);
 entities.EventoSistema.filter=async query=>{
  if(query.empresa_id!==company||query.correlation_id!==body.commandId)fail(403,'CRM_EVENT_SCOPE');
  return prior?[{id:body.commandId,empresa_id:company,correlation_id:body.commandId,entidade:'Cliente',comando:'nextos_'+action+'_Cliente',usuario_id:actor,registro_id:prior.client_id}]:[];
 };
 entities.EventoSistema.create=async e=>{
  if(!written||event||e.empresa_id!==company||e.entidade!=='Cliente'||e.registro_id!==written.payload.id||
     e.usuario_id!==actor||e.comando!=='nextos_'+action+'_Cliente'||e.correlation_id!==body.commandId)fail(403,'CRM_EVENT_SCOPE');
  const receipt=await db.query('INSERT INTO nextos_native.crm_lifecycle_command(company_id,command_id,actor_id,action,client_id,fingerprint,revision) VALUES($1,$2,$3,$4,$5,$6,$7::bigint)',[company,body.commandId,actor,action,written.payload.id,fingerprint,written.revision]);
  if(receipt.rowCount!==1)fail(503,'CRM_WRITE_UNCONFIRMED');
  event=true;return {id:body.commandId};
 };
 return {rejection:()=>rejection,confirm(payload){
  if(!payload?.record?.id||payload.auditRecorded!==true||(payload.idempotentReplay===true)!==Boolean(prior)||
   (prior?payload.record.id!==prior.client_id:!written||!event||payload.record.id!==written.payload.id))fail(503,'CRM_WRITE_UNCONFIRMED');
  const version=prior?clientRevision(payload.record.id):written.revision;
  // This value accompanies the exact row that was returned; it is never taken from JSON payload fields.
  return revision(version)?{...payload,record:{...payload.record,native_revision:version}}:payload;
 }};
}
