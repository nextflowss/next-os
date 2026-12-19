// Read-only runtime reachability, not approval to serve production traffic.
const sql='SELECT current_user AS role,current_database() AS database,pg_is_in_recovery() AS recovering';

export function createNativeRuntimeProbe({pools,roles,database,now=()=>performance.now(),ttlMs=5000,deadlineMs=4500}) {
 const checks=Object.entries(roles);
 if(!checks.length||checks.some(([name,role])=>typeof pools[name]?.query!=='function'||typeof role!=='string'))
  throw TypeError('Missing private runtime capability');
 let last=null,flight=null,answer=null;
 return async()=>{
  if(last&&now()<last.until)return last.ok;
  // If the response deadline passed but driver work is still winding down, do
  // not enqueue new queries on the same workload's connection pools.
  if(flight)return answer;
  const check=async([name,role])=>{
   try{
    const {rows}=await pools[name].query({text:sql,query_timeout:1800});
    return rows.length===1&&rows[0].role===role&&rows[0].database===database&&rows[0].recovering===false;
   }catch{return false;}
  };
  let timer;
  flight=Promise.all(checks.map(check));
  const observed=flight.then(result=>{
   flight=null;answer=null;
   return result.every(value=>value===true);
  });
  answer=Promise.race([observed,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),deadlineMs);})])
   .then(ok=>{clearTimeout(timer);last={ok,until:now()+ttlMs};return ok;});
  return answer;
 };
}

// Evaluate with the application's existing read-only operational role. Never
// infer approval from a reachable database or toggle the tenant's gate here.
const platformSql=`SELECT count(*)=1 AND COALESCE(bool_and(
 read_ready AND payload->>'status'='ativa' AND payload->'arquivado'='false'::jsonb
),false) AS ready FROM nextos_native.operational_company
WHERE payload->'is_plataforma'='true'::jsonb`;
export function createPlatformOperationalProbe(pool) {
 if(typeof pool?.query!=='function')throw TypeError('Missing operational runtime capability');
 let pending;
 return async()=>{
  if(pending)return pending;
  pending=Promise.resolve().then(()=>pool.query({text:platformSql,query_timeout:1800}))
   .then(r=>r.rows.length===1&&r.rows[0].ready===true,()=>false)
   .catch(()=>false).finally(()=>{pending=null;});
  return pending;
 };
}
export async function serveNativeRuntimeReadiness(req,res,{host,probe,platformProbe}) {
 const path=req.url;
 if(!['/health/ready','/health/private-ready'].includes(path)||!['GET','HEAD'].includes(req.method)||
  req.socket.remoteAddress!=='127.0.0.1'||req.socket.encrypted!==true||req.headers.host!==host||
  req.headers['x-forwarded-for']!==undefined||req.headers.forwarded!==undefined)return false;
 let ok=false;
 try{ok=await probe()===true;}catch{/* Missing observation is never a positive signal. */}
 let operational=false;
 if(ok)try{operational=await platformProbe()===true;}catch{/* Fail closed when missing or unavailable. */}
 const privateOnly=path==='/health/private-ready',privateReady=ok&&operational;
 const reason=!ok?'runtime_dependency_unavailable':!operational?'platform_operational_not_ready':'full_application_not_integrated';
 const body=privateOnly
  ? {privateReady,publicReady:false,...(privateReady?{}:{error:reason})}
  : {error:reason};
 res.writeHead(privateOnly&&privateReady?200:503,{'Content-Type':'application/json; charset=utf-8',
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 res.end(req.method==='HEAD'?undefined:JSON.stringify(body));
 return true;
}
