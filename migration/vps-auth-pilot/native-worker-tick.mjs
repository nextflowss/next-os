// Single bounded tick. Timers and activation remain explicit operator actions.
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const secret=v=>typeof v==='string'&&v.length>0&&v.length<=10000&&!/[\r\n\0]/.test(v);
const driveScopes=new Set(['https://www.googleapis.com/auth/drive','https://www.googleapis.com/auth/drive.file']);
const calendarScopes=new Set(['https://www.googleapis.com/auth/calendar.events','https://www.googleapis.com/auth/calendar.events.owned']);
export function createGoogleDriveCredentialResolver(rows,options){
 return createGoogleCredentialResolver(rows,options,'DRIVE_CREDENTIAL_UNAVAILABLE',driveScopes);
}
export function createGoogleCalendarCredentialResolver(rows,options){
 return createGoogleCredentialResolver(rows,options,'CALENDAR_CREDENTIAL_UNAVAILABLE',calendarScopes,true);
}
function createGoogleCredentialResolver(rows,{fetchImpl=globalThis.fetch}={},code,scopeAllowed,strictScope=false){
 const unavailable=()=>Object.assign(Error(code),{code});
 if(!Array.isArray(rows)||rows.length>500||typeof fetchImpl!=='function')throw unavailable();
 const mapped=new Map(),refs=new Set();
 for(const r of rows){
  if(!plain(r)||Object.keys(r).length!==5||!id(r.companyId)||!id(r.credentialRef)||!secret(r.clientId)||!secret(r.clientSecret)||!secret(r.refreshToken)||
    mapped.has(r.companyId)||refs.has(r.credentialRef))throw unavailable();
  mapped.set(r.companyId,{...r});refs.add(r.credentialRef);
 }
 return async({companyId,credentialRef})=>{
  const r=mapped.get(companyId);
  if(!r||r.credentialRef!==credentialRef)throw unavailable();
  try{
   const response=await fetchImpl('https://oauth2.googleapis.com/token',{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},redirect:'error',signal:AbortSignal.timeout(15000),
    body:new URLSearchParams({grant_type:'refresh_token',client_id:r.clientId,client_secret:r.clientSecret,refresh_token:r.refreshToken})
   });
   if(!response.ok)throw unavailable();
   const raw=await response.text();if(raw.length>100000)throw unavailable();
   const value=JSON.parse(raw);
   if(!plain(value)||!secret(value.access_token)||String(value.token_type||'').toLowerCase()!=='bearer'||
     !Number.isFinite(value.expires_in)||value.expires_in<60||value.expires_in>86400||
     value.refresh_token&&value.refresh_token!==r.refreshToken||
     value.scope!==undefined&&(typeof value.scope!=='string'||!value.scope.split(/\s+/).some(x=>scopeAllowed.has(x))||strictScope&&value.scope.split(/\s+/).some(x=>!scopeAllowed.has(x))))throw unavailable();
   return {companyId,credentialRef,accessToken:value.access_token};
  }catch{throw unavailable();}
 };
}
export async function runWorkerTick({kind,worker,maxJobs=kind==='maintenance'?10:2}){
 if(!['maintenance','drive','calendar'].includes(kind)||!Number.isInteger(maxJobs)||maxJobs<1||maxJobs>20||!worker||typeof worker.runOne!=='function')throw Error('INVALID_WORKER_TICK');
 const report={kind,queued:0,completed:0,retries:0,blocked:0,...(kind==='calendar'?{superseded:0}:{}),stopped:'limit'};
 if(kind==='maintenance'){
  if(typeof worker.enqueueDue!=='function')throw Error('INVALID_WORKER_TICK');
  const r=await worker.enqueueDue();
  if(r?.status!=='ok'||!Number.isSafeInteger(r.queued)||r.queued<0)throw Error('WORKER_NOT_READY');
  report.queued=r.queued;
 }
 for(let i=0;i<maxJobs;i++){
  const result=await worker.runOne();
  if(result?.status===(kind==='maintenance'?'succeeded':'delivered'))report.completed++;
  else if(result?.status==='retry_scheduled')report.retries++;
  else if(result?.status==='blocked')report.blocked++;
  else if(kind==='calendar'&&result?.status==='superseded')report.superseded++;
  else if(['idle','busy','gate_closed'].includes(result?.status)){report.stopped=result.status;break;}
  else throw Error('WORKER_UNCONFIRMED');
 }
 return report;
}
