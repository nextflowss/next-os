// This list is release policy, not a runtime flag. Do not remove an unported
// capability to obtain a 200. Register evidence probes in reviewed source only.
export const publicReadinessCapabilities=Object.freeze([
 'postgres_runtime','tenant_access','staff_authentication','client_portal',
 'contract_acceptance','external_attachments','stripe_billing','google_drive',
 'google_calendar','whatsapp','meta_instagram','openai','push_pwa',
 'permanent_workers','encrypted_offsite_recovery','public_https_ingress',
]);

export function createNativePublicReadiness(probes,{deadlineMs=4500}={}){
 if(probes===null||typeof probes!=='object'||Array.isArray(probes)||
  !Number.isInteger(deadlineMs)||deadlineMs<1||deadlineMs>5000||
  Object.keys(probes).some(name=>!publicReadinessCapabilities.includes(name)||typeof probes[name]!=='function'))
  throw TypeError('Invalid public readiness probes');
 // Snapshot explicit registrations. Later mutation of a caller's object cannot
 // alter release policy; environment booleans or unrecognized probes are rejected.
 const registered=publicReadinessCapabilities.map(name=>Object.hasOwn(probes,name)?probes[name]:null);
 let actual=null,answer=null;
 return async()=>{
  if(registered.some(probe=>probe===null))return false;
  if(actual)return answer;
  let timeout;
  actual=Promise.all(registered.map(probe=>Promise.resolve().then(()=>probe()).then(value=>value===true,()=>false)));
  const settled=actual.then(results=>{
   actual=null;answer=null;
   return results.every(ok=>ok===true);
  });
  // Share concurrent checks, but never cache a successful result. If the
  // deadline expires, do not enqueue new checks until pending work settles.
  answer=Promise.race([settled,new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),deadlineMs);})])
   .finally(()=>clearTimeout(timeout));
  return answer;
 };
}

export async function serveNativePublicReadiness(req,res,{host,probe}){
 if(req.url!=='/health/ready'||!['GET','HEAD'].includes(req.method)||
  req.socket.encrypted!==true||req.headers.host!==host)return false;
 let ready=false;
 try{ready=await probe()===true;}catch{/* The public route reports no internal failure details. */}
 res.writeHead(ready?200:503,{'Content-Type':'application/json; charset=utf-8',
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 res.end(req.method==='HEAD'?undefined:JSON.stringify({status:ready?'ready':'unavailable'}));
 return true;
}
