import {createHash,randomBytes} from 'node:crypto';
import {checkDriveProvider} from './native-drive-provider-preflight.mjs';
export const driveConsentPaths=Object.freeze({
 panel:'/os/config/google-drive',panelScript:'/os/config/google-drive.js',start:'/api/v1/native/drive-consent/start',callback:'/oauth/google/callback',confirm:'/oauth/google/confirmar',
});
const scope='https://www.googleapis.com/auth/drive.file';
const apexOrigin='https://nextflowss.com', wwwOrigin='https://www.nextflowss.com';
// Old isolated apex configurations keep their exact callback; WWW must be
// opted into by the owner of the dedicated Drive OAuth client on this runtime.
export function canonicalDriveConsentRedirect(origin,configuredRedirect){
 if(origin!==apexOrigin&&origin!==wwwOrigin)throw TypeError('Exact registered workspace hostname required');
 const expected=origin+driveConsentPaths.callback;
 if(configuredRedirect===expected||(origin===apexOrigin&&configuredRedirect===undefined))return expected;
 throw TypeError('Exact registered Drive redirect required');
}
const handle=()=>randomBytes(32).toString('base64url');
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
const token=v=>typeof v==='string'&&v.length>0&&v.length<=8192&&!/[\x00-\x20\x7f]/.test(v);
const flow=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
const sharedHeaders={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
 'Content-Security-Policy':"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
const cookieName='__Host-nextos_drive_flow';
const panelHeaders={...sharedHeaders,'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"};
const panel='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Google Drive da empresa | Next OS</title><script src="/os/config/google-drive.js" defer></script><main><h1>Google Drive da empresa</h1><p>O administrador conecta o armazenamento da empresa. Isso não muda o login da equipe.</p><form id="connect"><label for="workspace">Empresa</label><select id="workspace" required></select><button id="submit" type="submit" disabled>Conectar Drive da empresa</button></form><p id="feedback" role="status" aria-live="polite"></p></main>';
const panelScript=`const q=id=>document.getElementById(id);
const box=q('workspace'), button=q('submit'), feedback=q('feedback');
const read=async(path,options)=>fetch(path,{...options,credentials:'same-origin',cache:'no-store',redirect:'error'});
void (async()=>{
 try{
  const r=await read('/api/v1/staff/workspaces');
  const x=r.ok?await r.json():null;
  for(const item of x?.workspaces??[]){
   if(typeof item?.companyId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(item.companyId))continue;
   const o=document.createElement('option');o.value=item.companyId;o.textContent=item.companyId;box.append(o);
  }
  if(!box.options.length)throw Error();button.disabled=false;
 }catch{feedback.textContent='Entra no Next OS e seleciona uma empresa com acesso.';}
})();
q('connect').addEventListener('submit',async e=>{
 e.preventDefault();if(button.disabled)return;button.disabled=true;feedback.textContent='';
 try{
  const r=await read('/api/v1/native/drive-consent/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({companyId:box.value})});
  if(!r.ok)throw Error();
  const next=new URL((await r.json()).authorizationUrl);
  if(next.origin!=='https://accounts.google.com'||next.pathname!=='/o/oauth2/v2/auth'||next.username||next.password||next.hash)throw Error();
  window.location.assign(next.href);
 }catch{feedback.textContent='Só um administrador autorizado pode conectar o Drive desta empresa.';button.disabled=false;}
});`;
const completion='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Autorizar o Google Drive</title><h1>Autorizar o Google Drive</h1><p>Confirme para vincular esta autorização à sua empresa no Next OS.</p><form method="post" action="/oauth/google/confirmar"><button type="submit">Confirmar autorização</button></form>';
const reply=(res,n,result)=>{res.writeHead(n,{...sharedHeaders,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(result));};
const navigate=(res,to)=>{res.writeHead(303,{...sharedHeaders,Location:to});res.end();};
function cookie(req){
 const all=String(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookieName+'='));
 return all.length===1&&flow(all[0].slice(cookieName.length+1))?all[0].slice(cookieName.length+1):null;
}
function browserCookie(res,value,maxAge){
 res.setHeader('Set-Cookie',cookieName+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+maxAge);
}
async function form(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return null;
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;if(size>1024)return null;chunks.push(chunk);}
 try{const p=JSON.parse(Buffer.concat(chunks).toString('utf8'));return p&&Object.keys(p).length===1&&key(p.companyId)?p:null;}catch{return null;}
}
async function exchange(fetcher,fields){
 const r=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',
  headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},signal:AbortSignal.timeout(10000),
  body:new URLSearchParams(fields)});
 if(!r.ok||!String(r.headers.get('content-type')).startsWith('application/json'))throw Error('oauth_exchange_failed');
 const rd=r.body?.getReader();if(!rd)throw Error('oauth_exchange_failed');
 let size=0;const parts=[];
 try{while(true){const {done,value}=await rd.read();if(done)break;size+=value.byteLength;if(size>32768)throw Error('oauth_exchange_failed');parts.push(Buffer.from(value));}}finally{await rd.cancel().catch(()=>{});}
 const a=JSON.parse(Buffer.concat(parts).toString('utf8'));
 if(!token(a?.refresh_token)||!token(a?.access_token)||String(a.token_type).toLowerCase()!=='bearer'||
  typeof a.scope!=='string'||a.scope.trim()!==scope)throw Error('oauth_exchange_failed');
 return a;
}
const sessionDigest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sameSession=(a,b)=>a&&key(a.actorId)&&sessionDigest(a.sessionRef)&&a.actorId===b.actorId&&a.sessionRef===b.sessionRef;
// Capabilities must be injected by a trusted server. Never enable with an in-memory
// production store. Flow transitions must be durable, single-use and atomic;
// authorize must verify current in-scope company admin session AND the company Drive gate.
export function createNativeDriveConsentHttp({origin,clientId,clientSecret,configuredRedirect,authorize,lookupTarget,store,stageCredential,fetcher=fetch,now=Date.now}){
 const u=new URL(origin);
 if(u.origin!==origin||u.protocol!=='https:'||!token(clientId)||!token(clientSecret)||typeof authorize!=='function'||
  typeof lookupTarget!=='function'||typeof stageCredential!=='function'||typeof fetcher!=='function'||
  !['begin','prepare','readPending','consume'].every(k=>typeof store?.[k]==='function'))throw TypeError('Dedicated Drive authorization capabilities required');
 const redirectUri=canonicalDriveConsentRedirect(origin,configuredRedirect);
 return async(req,res)=>{
  try{
   if(!req.socket.encrypted||req.headers.host!==u.host)return reply(res,403,{error:'origin_required'});
   if(typeof req.url!=='string'||req.url.length>6144||!req.url.startsWith('/')||req.url.startsWith('//'))return reply(res,400,{error:'invalid_request'});
   const url=new URL(req.url,origin);
   if(req.method==='POST'&&req.headers.origin!==origin)return reply(res,403,{error:'origin_required'});
   if(req.method==='GET'&&!url.search&&[driveConsentPaths.panel,driveConsentPaths.panelScript].includes(url.pathname)){
    const page=url.pathname===driveConsentPaths.panel;
    res.writeHead(200,{...panelHeaders,'Content-Type':page?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});
    return res.end(page?panel:panelScript);
   }
   if(url.pathname===driveConsentPaths.start&&req.method==='POST'){
    const body=await form(req);
    if(!body||url.search)return reply(res,400,{error:'invalid_request'});
    const {companyId}=body;
    const admin=await authorize(req,companyId);
    const target=admin?await lookupTarget(companyId,admin):null;
    if(!admin||!key(admin.actorId)||!sessionDigest(admin.sessionRef)||target?.companyId!==companyId||!key(target.credentialRef)||
       !key(target.expectedPermissionId)||!key(target.rootFolderId))return reply(res,403,{error:'drive_not_authorized'});
    const state=handle(),binding=handle(),verifier=handle();
    if(!await store.begin({flowHash:hash(state),browserHash:hash(binding),companyId,actorId:admin.actorId,
     sessionRef:admin.sessionRef,target,verifier,expiresAt:now()+300000}))return reply(res,409,{error:'drive_flow_busy'});
    const dest=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    dest.search=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',access_type:'offline',
     prompt:'consent',scope,state,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')}).toString();
    browserCookie(res,binding,300);
    return reply(res,200,{authorizationUrl:dest.href});
   }
   if(url.pathname===driveConsentPaths.callback&&req.method==='GET'){
    const binding=cookie(req),states=url.searchParams.getAll('state'),codes=url.searchParams.getAll('code');
    if(!binding||states.length!==1||!flow(states[0])||codes.length!==1||!token(codes[0])||url.searchParams.has('error'))
     return reply(res,400,{error:'drive_callback_not_accepted'});
    if(!await store.prepare({flowHash:hash(states[0]),browserHash:hash(binding),code:codes[0],now:now()}))
     return reply(res,400,{error:'drive_callback_not_accepted'});
    return navigate(res,driveConsentPaths.confirm);
   }
   if(url.pathname===driveConsentPaths.confirm&&!url.search&&['GET','POST'].includes(req.method)){
    const binding=cookie(req);
    const pending=binding?await store.readPending({browserHash:hash(binding),now:now()}):null;
    if(!pending)return reply(res,403,{error:'drive_not_authorized'});
    if(req.method==='GET'){
     res.writeHead(200,{...sharedHeaders,'Content-Type':'text/html; charset=utf-8'});return res.end(completion);
    }
    if(!sameSession(await authorize(req,pending.companyId),pending))return reply(res,403,{error:'drive_not_authorized'});
    const current=await lookupTarget(pending.companyId,pending);
    if(!current||!['companyId','credentialRef','expectedPermissionId','rootFolderId'].every(k=>current[k]===pending.target?.[k]))
     return reply(res,409,{error:'drive_target_changed'});
    const ready=await store.consume({browserHash:hash(binding),flowHash:pending.flowHash,now:now()});
    if(!ready||!token(ready.code)||!flow(ready.verifier)||!sameSession(ready,pending))return reply(res,409,{error:'drive_flow_expired'});
    browserCookie(res,'',0);
    const {companyId,credentialRef}=pending.target;
    const a=await exchange(fetcher,{grant_type:'authorization_code',client_id:clientId,client_secret:clientSecret,
      redirect_uri:redirectUri,code:ready.code,code_verifier:ready.verifier});
    await checkDriveProvider({target:pending.target,fetchImpl:fetcher,getAccessToken:async()=>({companyId,credentialRef,accessToken:a.access_token})});
    if(!sameSession(await authorize(req,companyId),pending))return reply(res,403,{error:'drive_not_authorized'});
    // Staging capability must atomically recheck company admin, gate and session and store encrypted,
    // server-side only. It must never activate, replace or disclose credentials.
    if(await stageCredential({companyId,credentialRef,actorId:pending.actorId,sessionRef:pending.sessionRef,target:pending.target,clientId,refreshToken:a.refresh_token})!==true)
     return reply(res,409,{error:'drive_staging_unavailable'});
    return reply(res,200,{status:'authorization_staged',activated:false,uploadVerified:false});
   }
   return reply(res,404,{error:'not_found'});
  }catch{return reply(res,502,{error:'drive_authorization_unavailable'});}
 };
}
