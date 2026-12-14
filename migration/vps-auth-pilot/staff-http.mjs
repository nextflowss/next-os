import { createHmac } from 'node:crypto';
const cookieName='__Host-nextos_staff';
const attrs='Path=/; Secure; HttpOnly; SameSite=Strict';
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const companyPattern=/^[A-Za-z0-9_-]{1,120}$/;
const maxBody=4096;
const routes=new Set(['/pilot/staff/login','/pilot/staff/access','/pilot/staff/logout']);
function readCookie(req){
  const values=(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(cookieName+'='));
  if(values.length!==1)return null;
  const token=values[0].slice(cookieName.length+1);return tokenPattern.test(token)?token:null;
}
function reply(res,status,body,extra={}){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",...extra});
  res.end(JSON.stringify(body));
}
async function payload(req){
  if((req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/json')throw 415;
  if(Number(req.headers['content-length'])>maxBody)throw 413;
  const parts=[];let size=0;
  for await(const part of req.iterator({destroyOnReturn:false})){
    size+=part.length;if(size>maxBody)throw 413;parts.push(part);
  }
  let data;try{data=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw 400;}
  if(!data||Array.isArray(data)||typeof data!=='object')throw 400;
  return data;
}
// Durable limiter contract. The store must atomically enforce policy and bound retention.
// Only keyed account digests (not emails or IPs) reach this adapter.
export function createStaffAttemptGate({key,consume}){
  if(!Buffer.isBuffer(key)||key.length<32||typeof consume!=='function')throw new TypeError('Dedicated limiter key and durable store required');
  const secret=Buffer.from(key);
  return email=>consume(createHmac('sha256',secret).update('nextos-staff-attempt-v1\0'+email.trim().toLowerCase()).digest('hex'));
}
// Isolated route composition, not a listener or public deployment. Mount only behind
// a validated TLS origin and the owner's separate staging Access boundary.
export function createStaffHttp({origin,auth,admitAttempt,now=Date.now}){
  const u=new URL(origin);
  if(u.protocol!=='https:'||u.origin!==origin||typeof admitAttempt!=='function'||!['signIn','getAccess','signOut'].every(k=>typeof auth?.[k]==='function'))throw new TypeError('HTTPS, audited auth and limiter required');
  return async(req,res,next)=>{
    let claimed=false;
    try{
      if(!req.url?.startsWith('/')||req.url.startsWith('//'))return reply(res,400,{error:'invalid_request'});
      const url=new URL(req.url,origin);
      if(!routes.has(url.pathname))return await next(req,res);
      claimed=true;
      if(url.origin!==origin||!req.socket.encrypted||req.headers.host!==u.host)return reply(res,403,{error:'access_denied'});
      const method=req.method, token=readCookie(req);
      if(method==='POST'&&req.headers.origin!==origin)return reply(res,403,{error:'access_denied'});
      if(method==='POST'&&url.pathname==='/pilot/staff/login'&&!url.search){
        const body=await payload(req);
        if(Object.keys(body).some(k=>!['email','password'].includes(k))||typeof body.email!=='string'||body.email.length>254||!body.email.trim()||typeof body.password!=='string'||Buffer.byteLength(body.password)>256)return reply(res,400,{error:'invalid_request'});
        if(await admitAttempt(body.email)!==true)return reply(res,429,{error:'try_later'},{'Retry-After':'60'});
        const result=await auth.signIn(body.email,body.password);
        if(result.outcome==='busy')return reply(res,429,{error:'try_later'},{'Retry-After':'1'});
        if(result.outcome!=='ok')return reply(res,401,{error:'invalid_credentials'});
        if(!tokenPattern.test(result.token)||!Number.isFinite(result.expires)||result.expires<=now())throw Error('Invalid session');
        try{if(token)await auth.signOut(token);}catch{await auth.signOut(result.token);throw Error('Session rotation unavailable');}
        const age=Math.min(28800,Math.floor((result.expires-now())/1000));
        return reply(res,200,{authenticated:true},{'Set-Cookie':`${cookieName}=${result.token}; ${attrs}; Max-Age=${age}`});
      }
      if(method==='GET'&&url.pathname==='/pilot/staff/access'){
        const ids=url.searchParams.getAll('company');
        if(ids.length!==1||!companyPattern.test(ids[0])||[...url.searchParams.keys()].some(k=>k!=='company'))return reply(res,400,{error:'invalid_request'});
        if(!token)return reply(res,403,{error:'access_denied'});
        const access=await auth.getAccess(token,ids[0]);
        if(!access||access.companyId!==ids[0])return reply(res,403,{error:'access_denied'});
        return reply(res,200,{companyId:access.companyId,role:access.role});
      }
      if(method==='POST'&&url.pathname==='/pilot/staff/logout'&&!url.search){
        try{if(token)await auth.signOut(token);}catch{return reply(res,503,{error:'logout_unavailable'},{'Set-Cookie':`${cookieName}=; ${attrs}; Max-Age=0`});}
        return reply(res,200,{authenticated:false},{'Set-Cookie':`${cookieName}=; ${attrs}; Max-Age=0`});
      }
      return reply(res,404,{error:'not_found'});
    }catch(e){
      if(!res.headersSent)reply(res,[400,413,415].includes(e)?e:503,{error:[400,413,415].includes(e)?'invalid_request':'service_unavailable'},{Connection:'close'});
      else res.destroy();
    }finally{if(claimed)req.resume();}
  };
}
