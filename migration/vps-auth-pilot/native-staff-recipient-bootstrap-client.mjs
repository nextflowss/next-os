import {createBrowserStaffRecipientSession} from './native-staff-browser-recipient.mjs';
import {
 allowedStaffRecipientBootstrapOrigin,staffRecipientBootstrapOrigin,staffRecipientBootstrapPath,validBootstrapTick,validStaffRecipientBootstrap,
} from './native-staff-recipient-bootstrap-contract.mjs';

async function readLimitedJson(response){
 const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
 if(type!=='application/json'||!response.body?.getReader)throw Error('invalid');
 const reader=response.body.getReader();
 const buffer=new Uint8Array(768);
 let offset=0;
 try{
  while(true){
   const {value,done}=await reader.read();
   if(done)break;
   if(value.length>buffer.length-offset)throw Error('invalid');
   buffer.set(value,offset);offset+=value.length;
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,offset)));
 }finally{try{await reader.cancel();}finally{reader.releaseLock();}}
}

// No URL parameters, hand-typed scope, token, credential, recipient ID, or
// assertion derived from an incoming challenge. Only the site-pinned private
// bootstrap response can initialize this path.
export async function bootstrapBrowserStaffRecipientSession({browser=globalThis.window,origin=staffRecipientBootstrapOrigin,now=Date.now,signal}={}){
 try{
  if(!allowedStaffRecipientBootstrapOrigin(origin)||!browser?.isSecureContext||browser.top!==browser||browser.location?.origin!==origin||
     typeof browser.fetch!=='function'||typeof now!=='function'||signal?.aborted)return null;
  const url=origin+staffRecipientBootstrapPath;
  const response=await browser.fetch(url,{method:'POST',mode:'same-origin',credentials:'same-origin',
   cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  if(response.status!==200||response.url!==url||response.redirected||signal?.aborted)return null;
  const bootstrap=await readLimitedJson(response);
  const start=now();
  if(!validStaffRecipientBootstrap(bootstrap,start,origin)||signal?.aborted)return null;
  const scopedClock=()=>{
   const tick=now();
   return !signal?.aborted&&validBootstrapTick(tick)&&tick>=start&&tick<bootstrap.expiresAtMs?tick:0;
  };
  const session=await createBrowserStaffRecipientSession({reviewedScope:bootstrap.scope,browser,now:scopedClock});
  if(!scopedClock()){session.cancel();return null;}
  return session; // only public device metadata plus existing one-shot methods
 }catch{return null;}
}
