// QA release policy. An authorization nominates an exact already-reviewed
// command, not a role-wide/tenant-wide grant. The existing SQL gate and
// ordinary access checks must still pass when this is connected to the runtime.
import {createHash} from 'node:crypto';
import {canPerform} from '../../base44/shared/nextos-access.ts';
import {normalizeNativeReversal,normalizeNativeSettlement} from './native-finance-settlement.mjs';
import {normalizeFinanceBatch} from './native-finance-batch.mjs';

const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const plain=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const operations=new Set(['settle_financial','reverse_financial','settle_financial_batch']);
const fields=['companyId','identityId','profileId','profileDigest','intentDigest','operation','startsAt','expiresAt'];
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const windowLimitMs=30*60*1000;
const date=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return NaN;
 const time=Date.parse(v);
 return Number.isFinite(time)&&new Date(time).toISOString()===v?time:NaN;
};
function canonicalJson(value){
 if(Array.isArray(value))return value.map(canonicalJson);
 if(plain(value))return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonicalJson(value[k])]));
 if(value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return value;
 throw TypeError('Non-JSON finance release context');
}
const sha=(domain,value)=>createHash('sha256').update(domain+'\0').update(JSON.stringify(canonicalJson(value))).digest('hex');
export function nativeFinanceReleaseProfileDigest(profile){
 if(!plain(profile)||!id(profile.id)||!id(profile.empresa_id)||!id(profile.user_id))throw TypeError('Finance release requires a canonical profile');
 return sha('nextos:finance-release:profile:v1',profile);
}
export function nativeFinanceReleaseIntentDigest(body){
 if(!plain(body)||!operations.has(body.operation)||!id(body.empresaId))throw TypeError('Finance release requires a valid command');
 if(body.operation==='settle_financial_batch'){
  const {empresaId,batchId,accounts,methods,date}=normalizeFinanceBatch(body);
  return sha('nextos:finance-release:intent:v1',{operation:body.operation,empresaId,batchId,accounts,methods,date});
 }
 if(typeof body.commandId!=='string'||Object.keys(body).some(k=>!['operation','empresaId','id','commandId','data','origin'].includes(k))||
  (Object.hasOwn(body,'origin')&&body.origin!=='funcao_backend'))throw TypeError('Unsupported finance release command fields');
 const normalized=(body.operation==='settle_financial'?normalizeNativeSettlement:normalizeNativeReversal)(body);
 return sha('nextos:finance-release:intent:v1',normalized);
}
export function validFinanceReleaseNomination(nomination){
 return plain(nomination)&&Object.keys(nomination).length===fields.length&&fields.every(k=>Object.hasOwn(nomination,k))&&
 [nomination.companyId,nomination.identityId,nomination.profileId].every(id)&&
 [nomination.profileDigest,nomination.intentDigest].every(digest)&&operations.has(nomination.operation)&&
 Number.isFinite(date(nomination.startsAt))&&Number.isFinite(date(nomination.expiresAt))&&
 date(nomination.expiresAt)>date(nomination.startsAt)&&date(nomination.expiresAt)-date(nomination.startsAt)<=windowLimitMs;
}
export function requireNominalFinanceRelease({scope,body,nomination,now=Date.now()}){
 if(!validFinanceReleaseNomination(nomination)||!Number.isFinite(now)||
  now<date(nomination.startsAt)||now>=date(nomination.expiresAt))fail(503,'NATIVE_FINANCE_RELEASE_UNAVAILABLE');
 const {companyId,identityId,profileId,operation}=nomination,profile=scope?.profile;
 if(body?.empresaId!==companyId||scope?.company?.id!==companyId||
  scope?.user?.id!==identityId||profile?.id!==profileId||profile?.empresa_id!==companyId||
  profile?.user_id!==identityId||profile?.status!=='ativo'||profile?.arquivado!==false||body?.operation!==operation)
  fail(403,'NATIVE_FINANCE_RELEASE_SCOPE');
 if(nativeFinanceReleaseProfileDigest(profile)!==nomination.profileDigest)
  fail(403,'NATIVE_FINANCE_RELEASE_PROFILE_CHANGED');
 if(nativeFinanceReleaseIntentDigest(body)!==nomination.intentDigest)
  fail(403,'NATIVE_FINANCE_RELEASE_INTENT_MISMATCH');
 return true;
}

// The isolated mode neither enables nor substitutes for the real write gate.
// No production settings parser forwards this option. Even its successful
// decision may be used only as a QA dry run response, before financial adapters.
export const financeReleaseQaDatabase='nextos_finance_release_qa';
export const financeReleaseQaRole='nextos_qa_finance_dry_run';
export const financeReleaseQaTransactionRole='nextos_qa_finance_transaction';
export function copyFinanceReleaseQaMode(value){
 if(value===undefined)return undefined;
 if(!plain(value)||Object.keys(value).some(k=>!['enabled','nomination','phase'].includes(k))||value.enabled!==true||
  (value.phase!==undefined&&value.phase!=='transactional_fixture')||
  (value.nomination!==undefined&&!validFinanceReleaseNomination(value.nomination)))throw TypeError('Invalid isolated finance QA mode');
 return Object.freeze({transactional:value.phase==='transactional_fixture',nomination:value.nomination===undefined?undefined:Object.freeze({...value.nomination})});
}
export async function checkFinanceReleaseQaMode({db,scope,body,mode}){
 const {rows}=await db.query(`SELECT current_database() AS database,current_user AS role,
  pg_catalog.current_setting('server_version_num')::integer AS version,
  pg_catalog.current_setting('transaction_read_only')='on' AS read_only,
  pg_catalog.has_table_privilege(current_user,'nextos_native.operational_finance_gate','SELECT') AS gate_can_read,
  NOT pg_catalog.has_any_column_privilege(current_user,'nextos_native.operational_finance_gate','INSERT,UPDATE')
    AND NOT pg_catalog.has_table_privilege(current_user,'nextos_native.operational_finance_gate','DELETE,TRUNCATE') AS gate_cannot_write
  FROM pg_catalog.pg_roles WHERE rolname=current_user AND NOT (rolsuper OR rolbypassrls)`);
 const settings=rows.length===1?rows[0]:null;
 const expectedRole=mode.transactional?financeReleaseQaTransactionRole:financeReleaseQaRole;
 if(settings?.database!==financeReleaseQaDatabase||settings.role!==expectedRole||
  !Number.isInteger(settings.version)||settings.version<160000||settings.version>=170000||
  settings.read_only===mode.transactional||typeof settings.read_only!=='boolean'||settings.gate_can_read!==true||settings.gate_cannot_write!==true)
  fail(503,'NATIVE_FINANCE_QA_WRONG_DATABASE');
 if(!scope||!canPerform({...scope.profile,empresa_plano:scope.company.plano,empresa_is_plataforma:scope.company.is_plataforma===true},'update','Financeiro'))
  fail(403,'NATIVE_FINANCE_RELEASE_SCOPE');
 requireNominalFinanceRelease({scope,body,nomination:mode.nomination});
 const gate=await db.query('SELECT settlement_ready FROM nextos_native.operational_finance_gate WHERE company_id=$1',[body.empresaId]);
 if(mode.transactional){
  if(gate.rows.length!==1||gate.rows[0].settlement_ready!==true)fail(503,'NATIVE_FINANCIAL_NOT_READY');
 }else if(gate.rows.length>1||gate.rows.some(row=>row.settlement_ready!==false))fail(503,'NATIVE_FINANCE_QA_GATE_OPEN');
 return mode.transactional;
}
