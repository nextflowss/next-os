import {createHash,randomBytes} from 'node:crypto';
const known=new Set(['google','microsoft','apple']);
const shape=/^[A-Za-z0-9_-]{43}$/;
const hash=v=>createHash('sha256').update(v).digest('hex');
const random=()=>randomBytes(32).toString('base64url');
const flowCookie='__Host-nextos_oauth',staffCookie='__Host-nextos_staff';
const flowAttrs='Path=/; Secure; HttpOnly; SameSite=None';
const staffAttrs='Path=/; Secure; HttpOnly; SameSite=Strict';
const clearFlow=flowCookie+'=; '+flowAttrs+'; Max-Age=0';
export const socialRoutes=new Set(['/auth/providers',...Array.from(known).flatMap(p=>['/auth/start/'+p,'/auth/callback/'+p])]);
function readCookie(req,name){
 const all=String(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));
 if(all.length!==1)return null;
 const value=all[0].slice(name.length+1);return shape.test(value)?value:null;
}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
function reply(res,status,payload,extra={}){
 res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8',...extra});
 res.end(JSON.stringify(payload));
}
function finish(res,success,sessionCookie){
 const cookies=[clearFlow];if(sessionCookie)cookies.push(sessionCookie);
 // A document on our own origin breaks the cross-site redirect chain before
 // using the Strict staff cookie. No tokens, provider messages or personal data.
 res.writeHead(success?200:401,{...headers,'Content-Type':'text/html; charset=utf-8','Set-Cookie':cookies});
 res.end(success?'<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/os"><title>Next OS</title><p>Sessão iniciada. <a href="/os">Abrir Next OS</a>.</p></html>':
  '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Next OS</title><p>Não foi possível entrar. <a href="/entrar">Voltar ao login</a>.</p></html>');
}
async function paramsFor(req,url,provider){
 if(provider!=='apple'){
  if(req.method!=='GET')throw Error('Invalid callback method');
  return url.searchParams;
 }
 if(req.method!=='POST'||url.search||String(req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/x-www-form-urlencoded')throw Error('Invalid callback method');
 const max=12288;if(Number(req.headers['content-length'])>max)throw Error('Callback too large');
 const parts=[];let size=0;
 for await(const part of req.iterator({destroyOnReturn:false})){size+=part.length;if(size>max)throw Error('Callback too large');parts.push(part);}
 return new URLSearchParams(Buffer.concat(parts).toString('utf8'));
}
function field(params,name,optional=false){
 const values=params.getAll(name);
 if(values.length!==1){if(optional&&!values.length)return null;throw Error('Invalid callback parameter');}
 if(!values[0]||values[0].length>4096||/[\x00-\x1f\x7f]/.test(values[0]))throw Error('Invalid callback parameter');
 return values[0];
}
export function createNativeSocialHttp({origin,protocol,state,store,revokeSessionHash,record,now=Date.now}){
 const expected=new URL(origin);
 if(expected.origin!==origin||expected.protocol!=='https:'||!Array.isArray(protocol?.availableProviders)||protocol.availableProviders.some(p=>!known.has(p))||
  typeof protocol.authorize!=='function'||typeof protocol.exchange!=='function'||typeof state?.start!=='function'||typeof state?.consume!=='function'||
  typeof store?.grantFederatedSession!=='function'||typeof revokeSessionHash!=='function'||typeof record!=='function')throw TypeError('Audited OAuth capabilities required');
 const configured=new Set(protocol.availableProviders);
 return async(req,res)=>{
  const target=String(req.url??''),path=target.split('?')[0];
  if(!socialRoutes.has(path))return reply(res,404,{error:'not_found'});
  try{
   if(!req.socket.encrypted||req.headers.host!==expected.host||target.length>6144)return reply(res,403,{error:'access_denied'});
   const url=new URL(target,origin);
   if(path==='/auth/providers'){
    if(req.method!=='GET'||url.search)return reply(res,405,{error:'invalid_request'});
    return reply(res,200,{providers:[...configured]});
   }
   const provider=path.split('/').at(-1);
   if(!configured.has(provider))return reply(res,404,{error:'not_found'});
   if(path.startsWith('/auth/start/')){
    if(req.method!=='POST'||url.search||req.headers.origin!==origin||Number(req.headers['content-length']??0)!==0||req.headers['transfer-encoding'])return reply(res,403,{error:'access_denied'});
    const stateValue=random(),browser=random(),nonce=random(),verifier=random(),old=readCookie(req,staffCookie);
    const location=protocol.authorize(provider,{state:stateValue,nonce,verifier});
    if(await state.start({provider,stateHash:hash(stateValue),browserHash:hash(browser),nonceHash:hash(nonce),verifier,previousSessionHash:old?hash(old):null})!==true)
     return reply(res,429,{error:'try_later'},{'Retry-After':'60'});
    return reply(res,200,{authorizeUrl:location},{'Set-Cookie':flowCookie+'='+browser+'; '+flowAttrs+'; Max-Age=300'});
   }
   let issued=null,success=false;
   try{
    const params=await paramsFor(req,url,provider);
    const stateValue=field(params,'state'),browser=readCookie(req,flowCookie);
    if(!shape.test(stateValue)||!browser)throw Error('Invalid flow');
    // Atomic one-use consume, bound to the initiating browser.
    const flow=await state.consume({provider,stateHash:hash(stateValue),browserHash:hash(browser)});
    if(!flow||field(params,'error',true))throw Error('Invalid flow');
    const code=field(params,'code');
    const claims=await protocol.exchange(provider,{code,flow});
    if(!claims||typeof claims.issuer!=='string'||typeof claims.subject!=='string'||!claims.subject)throw Error('Invalid claims');
    const token=random(),tokenHash=hash(token),expires=now()+28800000;
    if(await store.grantFederatedSession({provider,issuer:claims.issuer,subject:claims.subject,tokenHash,expires})!==true)throw Error('Unknown identity');
    issued=tokenHash;
    // No email matching, account creation or role inheritance.
    await record({action:'federation',outcome:'ok',provider});
    if(flow.previousSessionHash)await revokeSessionHash(flow.previousSessionHash);
    success=true;
    return finish(res,true,staffCookie+'='+token+'; '+staffAttrs+'; Max-Age=28800');
   }catch{
    if(issued&&!success){try{await revokeSessionHash(issued);}catch{return reply(res,503,{error:'service_unavailable'},{'Set-Cookie':clearFlow});}}
    try{await record({action:'federation',outcome:'invalid',provider});}catch{return reply(res,503,{error:'service_unavailable'},{'Set-Cookie':clearFlow});}
    return finish(res,false);
   }
  }catch{if(!res.headersSent)return reply(res,503,{error:'service_unavailable'});res.destroy();}
  finally{req.resume();}
 };
}
