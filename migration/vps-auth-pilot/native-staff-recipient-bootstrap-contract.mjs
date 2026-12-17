export const staffRecipientBootstrapPath='/auth/first-access/bootstrap';
export const staffRecipientBootstrapOrigin='https://nextflowss.com';
export const staffRecipientBootstrapWwwOrigin='https://www.nextflowss.com';
export const allowedStaffRecipientBootstrapOrigin=origin=>
 origin===staffRecipientBootstrapOrigin||origin===staffRecipientBootstrapWwwOrigin;
export const staffRecipientBootstrapVersion='nextos-staff-recipient-bootstrap-v1';
export const staffRecipientBootstrapTtlMs=300000;
export const scopeNames=['origin','company','identity','reviewRef','channelRef'];
const id=/^[A-Za-z0-9_-]{1,120}$/;
const reviewRef=/^[A-Za-z0-9_-]{22,160}$/;
const channelRef=/^[A-Za-z0-9_-]{43}$/;
export const exactBootstrapFields=(value,fields)=>value&&Object.getPrototypeOf(value)===Object.prototype&&
 Reflect.ownKeys(value).length===fields.length&&fields.every(field=>{
  const item=Object.getOwnPropertyDescriptor(value,field);
  return item&&Object.hasOwn(item,'value');
 });
export const validBootstrapTick=tick=>Number.isSafeInteger(tick)&&tick>0&&tick<Number.MAX_SAFE_INTEGER-staffRecipientBootstrapTtlMs;
const match=(value,pattern)=>typeof value==='string'&&pattern.test(value);
export function validStaffRecipientScope(scope,origin=staffRecipientBootstrapOrigin){
 return allowedStaffRecipientBootstrapOrigin(origin)&&exactBootstrapFields(scope,scopeNames)&&scope.origin===origin&&
  match(scope.company,id)&&match(scope.identity,id)&&match(scope.reviewRef,reviewRef)&&match(scope.channelRef,channelRef);
}
export function validStaffRecipientBootstrap(response,tick,origin=staffRecipientBootstrapOrigin){
 return validBootstrapTick(tick)&&exactBootstrapFields(response,['version','scope','expiresAtMs'])&&
  response.version===staffRecipientBootstrapVersion&&validStaffRecipientScope(response.scope,origin)&&
  validBootstrapTick(response.expiresAtMs)&&response.expiresAtMs>tick&&
  response.expiresAtMs-tick<=staffRecipientBootstrapTtlMs;
}
