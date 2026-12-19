import {createHmac} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {canPerform} from '../../base44/shared/nextos-access.ts';
import {lockCyclePieceProof} from './native-cycle-piece-lock.mjs';
import {projectPieceMetadataOperation,cyclePieceMetadataOperation} from './native-operational-policy.mjs';

const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const plain=v=>v!==null&&typeof v==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const revision=v=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const emptyLink=v=>v===null||v===undefined||v==='';
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const fields=Object.freeze({tema_titulo:240,legenda_pronta:16000});
const pieceStates=new Set(['briefing','roteiro','producao','revisao_interna']);
const projectStates=new Set(['planejamento','agendado','em_andamento']);
export function normalizeProjectPieceMetadata(body){
 const read=body?.operation==='get_project_piece_metadata';
 if(!plain(body)||!(read||body.operation==='update_project_piece_metadata')||!id(body.empresaId)||!id(body.id)||
  (Object.hasOwn(body,'cycleId')&&!id(body.cycleId))||
  Object.keys(body).some(k=>!(read?['operation','empresaId','id','cycleId']:['operation','empresaId','id','cycleId','commandId','expectedRevision','data']).includes(k)))
  fail(400,'INVALID_PIECE_METADATA_REQUEST');
 if(read)return body;
 if(typeof body.commandId!=='string'||!/^[A-Za-z0-9:_-]{8,128}$/.test(body.commandId)||!revision(body.expectedRevision)||
  !plain(body.data)||!Object.keys(body.data).length)fail(400,'INVALID_PIECE_METADATA_REQUEST');
 const data={};
 for(const k of Object.keys(body.data).sort()){
  const v=body.data[k];
  if(!Object.hasOwn(fields,k)||typeof v!=='string'||v.includes('\0')||/[\uD800-\uDFFF]/u.test(v)||v.length>fields[k])fail(400,'INVALID_PIECE_METADATA_PATCH');
  data[k]=v;
 }
 return {...body,data};
}

export async function runProjectPieceMetadata({db,scope,body,key,getAuthorization,token}){
 const company=body.empresaId,actor=scope.user.id,write=body.operation==='update_project_piece_metadata';
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 const authorization=typeof getAuthorization==='function'?getAuthorization():null;
 if(!authorization||authorization.companyId!==company||scope.company.id!==company||authorization.identityId!==actor||
  authorization.profileId!==profile.id||authorization.role!==profile.papel||authorization.operation!==(body.cycleId?cyclePieceMetadataOperation:projectPieceMetadataOperation)||
  authorization.cycleId!==body.cycleId||
  authorization.pieceId!==body.id||typeof authorization.profileDigest!=='string'||!/^[a-f0-9]{64}$/.test(authorization.profileDigest)||
  !canPerform(profile,'update','PecaConteudo'))fail(403,'FORBIDDEN');
 // Verify against the canonical PostgreSQL profile as well as the signed policy.
 // The same fence is checked immediately before persisting the receipt and row.
 const fence=`SELECT 1 FROM nextos_native.project_piece_metadata_gate g JOIN nextos_native.operational_profile p USING(company_id)
  JOIN nextos_native.operational_company c USING(company_id)
  JOIN nextos_auth.membership m ON m.company_id=p.company_id AND m.identity_id=p.identity_id
  JOIN nextos_auth.identity i ON i.id=m.identity_id
  WHERE g.company_id=$1 AND g.write_ready AND c.read_ready AND c.payload->>'status'='ativa' AND c.payload->'arquivado'='false'::jsonb
  AND p.identity_id=$2 AND p.profile_id=$3 AND m.enabled AND i.enabled AND m.role=$4
  AND i.email=p.payload->>'email_normalizado' AND encode(sha256(convert_to(p.payload::text,'UTF8')),'hex')=$5`;
 const fenceArgs=[company,actor,profile.id,profile.papel==='admin'?'admin':'operations',authorization.profileDigest];
 const find=async(resource,recordId,lock='')=>{
  const {rows}=await db.query("SELECT payload,revision::text FROM nextos_native.operational_record WHERE company_id=$1 AND resource=$2 AND record_id=$3"+lock,[company,resource,recordId]);
  if(rows.length>1||rows.some(r=>!plain(r.payload)||r.payload.empresa_id!==company||r.payload.id!==recordId||!revision(r.revision)))fail(503,'PIECE_METADATA_UNCONFIRMED');
  return rows[0]??null;
 };
 if((await db.query(fence,fenceArgs)).rows.length!==1)fail(503,'PIECE_METADATA_NOT_READY');
 const record=await find('PecaConteudo',body.id,write&&!body.cycleId?' FOR UPDATE':'');
 if(!record)fail(404,'RECORD_NOT_FOUND');
 const piece=record.payload;
 if(body.cycleId){
  await lockCyclePieceProof({db,token,scope,company,cycleId:body.cycleId,piece,now:new Date()});
  // The row has now been fenced with the rest of the graph by lock_scope.
  const current=await find('PecaConteudo',body.id);
  if(current?.revision!==record.revision||!isDeepStrictEqual(current?.payload,piece))fail(409,'PIECE_REVISION_CHANGED');
 }else{
  if(!id(piece.projeto_id)||!emptyLink(piece.ciclo_mensal_id)||!id(piece.cliente_id)||!id(piece.responsavel_id))fail(409,'PIECE_CONTEXT_REVIEW_REQUIRED');
  const project=(await find('Projeto',piece.projeto_id,write?' FOR SHARE':''))?.payload;
  if(!project||project.cliente_id!==piece.cliente_id)fail(409,'PIECE_CONTEXT_REVIEW_REQUIRED');
  if(profile.papel==='producao'&&piece.responsavel_id!==profile.id&&project.responsavel_id!==profile.id)
   fail(403,'RESPONSIBILITY_SCOPE_FORBIDDEN');
  if(piece.arquivado!==false||piece.publicado!==false||!pieceStates.has(piece.status_da_peca)||
   project.arquivado!==false||!projectStates.has(project.status))fail(409,'PIECE_WORKFLOW_REVIEW_REQUIRED');
  const client=await db.query('SELECT payload FROM nextos_native.client WHERE company_id=$1 AND client_id=$2',[company,piece.cliente_id]);
  if(client.rows.length!==1||client.rows[0].payload?.empresa_id!==company||client.rows[0].payload?.id!==piece.cliente_id||client.rows[0].payload?.arquivado!==false)
   fail(409,'PIECE_CONTEXT_REVIEW_REQUIRED');
  const contractId=project.contrato_id;
  if(!emptyLink(contractId)){
   if(!id(contractId))fail(409,'PIECE_CONTEXT_REVIEW_REQUIRED');
   const contract=(await find('Contrato',contractId,write?' FOR SHARE':''))?.payload;
   if(!contract||contract.arquivado!==false||contract.cliente_id!==piece.cliente_id||contract.tipo_valor!=='total'||contract.status_contrato!=='ativo')
    fail(409,'PIECE_WORKFLOW_REVIEW_REQUIRED');
  }
 }
 for(const field of Object.keys(fields))
  if(piece[field]!==undefined&&piece[field]!==null&&typeof piece[field]!=='string')fail(409,'PIECE_METADATA_REVIEW_REQUIRED');
 const result=(payload,version,flags={})=>({record:{id:body.id,tema_titulo:payload.tema_titulo??'',legenda_pronta:payload.legenda_pronta??''},revision:version,...flags});
 if(getAuthorization()!==authorization)fail(403,'FORBIDDEN');
 if(!write)return result(piece,record.revision);
 const fingerprint=createHmac('sha256',key).update('project-piece-metadata\0'+JSON.stringify([company,actor,body.id,authorization.profileDigest,body.expectedRevision,body.data,...(body.cycleId?[body.cycleId]:[])])).digest('hex');
 const prior=(await db.query('SELECT actor_id,piece_id,fingerprint FROM nextos_native.project_piece_metadata_event WHERE company_id=$1 AND command_id=$2',[company,body.commandId])).rows[0];
 if(prior){
  if(getAuthorization()!==authorization)fail(403,'FORBIDDEN');
  if(prior.actor_id!==actor||prior.piece_id!==body.id||prior.fingerprint!==fingerprint)fail(409,'COMMAND_REPLAY_CONFLICT');
  // Return current canonical values, never overwrite a newer edit on replay.
  return result(piece,record.revision,{auditRecorded:true,idempotentReplay:true});
 }
 if(record.revision!==body.expectedRevision)fail(409,'PIECE_REVISION_CHANGED');
 const delta=Object.fromEntries(Object.entries(body.data).filter(([k,v])=>v!==(piece[k]??'')));
 const changed=Object.keys(delta).length>0;
 const next={...piece,...delta,...(changed?{updated_date:new Date().toISOString()}: {})};
 const nextRevision=changed?(BigInt(record.revision)+1n).toString():record.revision;
 if(!revision(nextRevision))fail(409,'PIECE_METADATA_UNCONFIRMED');
 if(getAuthorization()!==authorization)fail(403,'FORBIDDEN');
 const event=await db.query(`INSERT INTO nextos_native.project_piece_metadata_event
  (company_id,command_id,actor_id,piece_id,fingerprint,revision,title_changed,caption_changed)
  SELECT $1,$6,$2,$7,$8,$9::bigint,$10,$11
  WHERE EXISTS (${fence})
  ON CONFLICT (company_id,command_id) DO NOTHING RETURNING command_id`,
  [...fenceArgs,body.commandId,body.id,fingerprint,nextRevision,Object.hasOwn(delta,'tema_titulo'),Object.hasOwn(delta,'legenda_pronta')]);
 if(event.rowCount!==1)fail(409,'PIECE_METADATA_COMMAND_CONFLICT');
 if(changed){
  if(getAuthorization()!==authorization)fail(403,'FORBIDDEN');
  const updated=await db.query(`UPDATE nextos_native.operational_record SET payload=payload||$8::jsonb,revision=revision+1
   WHERE company_id=$1 AND resource='PecaConteudo' AND record_id=$6 AND revision=$7::bigint
   AND EXISTS (${fence})
   RETURNING payload,revision::text`,[...fenceArgs,body.id,record.revision,JSON.stringify({...delta,updated_date:next.updated_date})]);
  if(updated.rowCount!==1||updated.rows[0].revision!==nextRevision||
   !isDeepStrictEqual(updated.rows[0].payload,next))fail(503,'PIECE_METADATA_UNCONFIRMED');
  return result(updated.rows[0].payload,nextRevision,{auditRecorded:true,idempotentReplay:false});
 }
 return result(piece,nextRevision,{auditRecorded:true,idempotentReplay:false});
}
