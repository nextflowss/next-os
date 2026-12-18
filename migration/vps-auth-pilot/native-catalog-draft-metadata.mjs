import {createHmac} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {canAccessModule,canPerform} from '../../base44/shared/nextos-access.ts';
import {cycleReleaseDatabase,cycleReleaseOrigin} from './native-cycle-release-policy.mjs';

export const catalogDraftDatabase=cycleReleaseDatabase;
export const catalogDraftOrigin=cycleReleaseOrigin;
export const catalogDraftOperations=new Set(['get_catalog_draft_metadata','update_catalog_draft_metadata']);
const fields=Object.freeze({especificacao:300,resumo_comercial:2000});
const scopeKeys=['companyId','identityId','profileId','profileDigest'];
const stableMode='private-unlinked-product-drafts';
const stableOperation='update_catalog_draft_metadata';
const maximumProjection=200;
const isStable=value=>value?.mode===stableMode&&value?.operation===stableOperation;
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const maxRevision=9223372036854775807n;
const revision=v=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=maxRevision;
const plain=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};

export function validCatalogDraftNomination(value){
 if(!plain(value))return false;
 const stable=isStable(value);
 const keys=[...scopeKeys,...(stable?['mode','operation']:['itemId'])];
 return Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key))&&
  [value.companyId,value.identityId,value.profileId,...(stable?[]:[value.itemId])].every(id)&&
  typeof value.profileDigest==='string'&&/^[a-f0-9]{64}$/.test(value.profileDigest);
}

export function normalizeCatalogDraftMetadata(body){
 const write=body?.operation==='update_catalog_draft_metadata';
 const keys=['operation','empresaId','id',...(write?['commandId','expectedRevision','data']:[])];
 if(!plain(body)||!catalogDraftOperations.has(body.operation)||!id(body.empresaId)||!id(body.id)||
  Object.keys(body).length!==keys.length||keys.some(k=>!Object.hasOwn(body,k)))
  fail(400,'INVALID_CATALOG_DRAFT_REQUEST');
 if(!write)return body;
 if(!uuid(body.commandId)||!revision(body.expectedRevision)||!plain(body.data)||!Object.keys(body.data).length)
  fail(400,'INVALID_CATALOG_DRAFT_REQUEST');
 const data={};
 for(const field of Object.keys(body.data).sort()){
  const value=body.data[field];
  if(!Object.hasOwn(fields,field)||typeof value!=='string'||value.includes('\0')||value.length>fields[field])
   fail(400,'INVALID_CATALOG_DRAFT_PATCH');
  data[field]=value;
 }
 return {...body,data};
}

export async function canUseCatalogDraftMetadata(db,scope,nomination){
 if(!nomination||nomination.companyId!==scope.company.id||nomination.profileId!==scope.profile.id||
  nomination.identityId!==scope.user.id||scope.profile.papel!=='admin')return false;
 const profile={...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true};
 if(!canAccessModule(profile,'catalogo')||!canPerform(profile,'update','Catalogo'))return false;
 const {rows}=await db.query(`SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest
  FROM nextos_native.operational_profile WHERE company_id=$1 AND identity_id=$2 AND profile_id=$3`,
  [nomination.companyId,nomination.identityId,nomination.profileId]);
 return rows.length===1&&rows[0].digest===nomination.profileDigest;
}

const linkedRecordPredicate=`linked.company_id=$1 AND linked.resource IN ('Contrato','Projeto','CicloMensal','SimulacaoDivisao')`;
const isPrivateProductDraft=(record,recordId,company)=>plain(record)&&record.id===recordId&&record.empresa_id===company&&
 record.tipo_item==='produto'&&record.status==='rascunho'&&record.arquivado===false&&record.visivel_no_site===false&&record.destaque_site===false;
const validStoredMetadata=record=>Object.entries(fields).every(([field,limit])=>{
 const value=record[field];
 return value===undefined||(typeof value==='string'&&!value.includes('\0')&&value.length<=limit);
});

export async function projectCatalogDraftMetadata({db,scope,key,authorization,companyId}){
 if(!isStable(authorization)){
  const confirmed=await runCatalogDraftMetadata({db,scope,key,authorization,
   body:{operation:'get_catalog_draft_metadata',empresaId:companyId,id:authorization.itemId}});
  return {nativeCatalogDraftMetadataId:confirmed.record.id};
 }
 if(authorization.companyId!==companyId||!await canUseCatalogDraftMetadata(db,scope,authorization))return {};
 const {rows}=await db.query(`SELECT item.record_id,item.payload,item.revision::text FROM nextos_native.operational_record item
  WHERE item.company_id=$1 AND item.resource='Catalogo'
  AND item.payload @> '{"tipo_item":"produto","status":"rascunho","arquivado":false,"visivel_no_site":false,"destaque_site":false}'::jsonb
  AND NOT EXISTS(SELECT 1 FROM nextos_native.operational_record linked WHERE ${linkedRecordPredicate}
   AND (linked.payload->>'produto_catalogo_id'=item.record_id OR linked.payload->>'produto_id'=item.record_id))
  ORDER BY item.record_id LIMIT $2`,[companyId,maximumProjection]);
 const nativeCatalogDraftMetadataIds=rows.filter(({record_id,payload,revision:version})=>id(record_id)&&revision(version)&&
  isPrivateProductDraft(payload,record_id,companyId)&&validStoredMetadata(payload)).map(({record_id})=>record_id);
 return {nativeCatalogDraftMetadataIds};
}

export async function runCatalogDraftMetadata({db,scope,body,key,authorization}){
 const company=body.empresaId,actor=scope.user.id,write=body.operation==='update_catalog_draft_metadata';
 if(!authorization)fail(503,'CATALOG_DRAFT_NOT_READY');
 if((!isStable(authorization)&&authorization.itemId!==body.id)||authorization.companyId!==company||
    !await canUseCatalogDraftMetadata(db,scope,authorization))fail(403,'FORBIDDEN');
 const {rows}=await db.query(`SELECT payload,revision::text FROM nextos_native.operational_record
  WHERE company_id=$1 AND resource='Catalogo' AND record_id=$2`+(write?' FOR UPDATE':''),[company,body.id]);
 if(rows.length!==1)fail(404,'RECORD_NOT_FOUND');
 const {payload:current,revision:version}=rows[0];
 if(!plain(current)||current.id!==body.id||current.empresa_id!==company||!revision(version))fail(503,'CATALOG_DRAFT_UNCONFIRMED');
 if(!isPrivateProductDraft(current,body.id,company)||!validStoredMetadata(current))fail(409,'CATALOG_DRAFT_REVIEW_REQUIRED');
 const reference=await db.query(`SELECT 1 FROM nextos_native.operational_record linked
  WHERE ${linkedRecordPredicate} AND (linked.payload->>'produto_catalogo_id'=$2 OR linked.payload->>'produto_id'=$2) LIMIT 1`,[company,body.id]);
 if(reference.rows.length)fail(409,'CATALOG_DRAFT_REVIEW_REQUIRED');
 const output=(record,rev,flags={})=>({record:{id:record.id,especificacao:record.especificacao??'',resumo_comercial:record.resumo_comercial??''},revision:rev,...flags});
 if(!write)return output(current,version);
 const receiptId='native_catalog_draft:'+body.commandId;
 const fingerprint=createHmac('sha256',key).update('catalog-draft-metadata\0'+JSON.stringify([company,actor,body.id,body.expectedRevision,body.data])).digest('hex');
 const existing=await db.query(`SELECT resource,record_id,actor_id,action,fingerprint FROM nextos_native.module_lifecycle_command
   WHERE company_id=$1 AND command_id=$2`,[company,receiptId]);
 if(existing.rows.length){
  const prior=existing.rows[0];
  if(existing.rows.length!==1||prior.resource!=='Catalogo'||prior.record_id!==body.id||prior.actor_id!==actor||
     prior.action!=='update'||prior.fingerprint!==fingerprint)fail(409,'CATALOG_DRAFT_REPLAY_CONFLICT');
  // Replay never gives the form an older view over data changed afterward.
  return output(current,version,{auditRecorded:true,idempotentReplay:true});
 }
 if(version!==body.expectedRevision||BigInt(version)===maxRevision)fail(409,'CATALOG_DRAFT_STALE');
 const changes=Object.fromEntries(Object.entries(body.data).filter(([field,value])=>(current[field]??'')!==value));
 if(!Object.keys(changes).length)fail(409,'CATALOG_DRAFT_UNCHANGED');
 changes.updated_date=new Date().toISOString();
 const nextVersion=(BigInt(version)+1n).toString();
 const changed=await db.query(`UPDATE nextos_native.operational_record SET payload=payload||$4::jsonb,revision=revision+1
   WHERE company_id=$1 AND resource='Catalogo' AND record_id=$2 AND revision=$3::bigint RETURNING payload,revision::text`,
  [company,body.id,version,JSON.stringify(changes)]);
 if(changed.rowCount!==1||changed.rows[0].revision!==nextVersion||!isDeepStrictEqual(changed.rows[0].payload,{...current,...changes}))
  fail(503,'CATALOG_DRAFT_UNCONFIRMED');
 const inserted=await db.query(`INSERT INTO nextos_native.module_lifecycle_command(company_id,resource,record_id,command_id,actor_id,action,fingerprint,revision)
  VALUES($1,'Catalogo',$2,$3,$4,'update',$5,$6::bigint) ON CONFLICT (company_id,command_id) DO NOTHING`,
  [company,body.id,receiptId,actor,fingerprint,nextVersion]);
 if(inserted.rowCount!==1)fail(409,'CATALOG_DRAFT_REPLAY_CONFLICT');
 return output(changed.rows[0].payload,nextVersion,{auditRecorded:true,idempotentReplay:false});
}
