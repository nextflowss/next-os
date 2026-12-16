const START='/api/v1/public/checkout/start';
const BUYER_GOOGLE='/auth/checkout/google';
const STATUS='/api/v1/public/checkout/status';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const checkoutId=/^cs_(?:live|test)_[A-Za-z0-9]{1,200}$/;
const activationKey=/^[A-Za-z0-9_-]{43}$/;
const safeError=(type)=>new Error(type==='status'?'Não foi possível verificar a ativação agora.':type==='google'?'Não foi possível iniciar o primeiro acesso agora.':'Não foi possível abrir o pagamento agora.');
const record=(v)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const bounded=(v,max)=>typeof v==='string'&&v.trim().length>=2&&v.length<=max;
function acceptedUrl(v){
 if(typeof v!=='string'||v.length>4096||v.trim()!==v) return false;
 try{
  const parsed=new URL(v);
  return parsed.protocol==='https:'&&parsed.host==='checkout.stripe.com'&&!parsed.username&&!parsed.password&&parsed.pathname.startsWith('/c/pay/');
 }catch{return false;}
}
function googleAuthorize(v){
 if(typeof v!=='string'||v.length>4096||v.trim()!==v)return false;
 try{
  const u=new URL(v);
  if(u.origin!=='https://accounts.google.com'||u.pathname!=='/o/oauth2/v2/auth'||u.username||u.password||u.hash)return false;
  const p=u.searchParams, only=(name)=>p.getAll(name).length===1?p.get(name):null;
  return only('redirect_uri')==='https://nextflowss.com/auth/callback/google'&&only('response_type')==='code'&&
    (only('response_mode')===null||only('response_mode')==='query')&&
    only('code_challenge_method')==='S256'&&/^[A-Za-z0-9_-]{43}$/.test(only('code_challenge')||'')&&
    /^[A-Za-z0-9_-]{20,256}$/.test(only('state')||'')&&/^[A-Za-z0-9_-]{20,256}$/.test(only('nonce')||'');
 }catch{return false;}
}
function validActivation(sessionId,activationToken){
 return typeof sessionId==='string'&&checkoutId.test(sessionId)&&typeof activationToken==='string'&&activationKey.test(activationToken);
}
export function createNativeSalesClient({fetcher=globalThis.fetch, makeId=()=>globalThis.crypto.randomUUID()}={}){
 let intent=null;
 async function request(path,payload,type,key){
  try{
   const headers={'Content-Type':'application/json',Accept:'application/json'};
   if(key)headers['Idempotency-Key']=key;
   const res=await fetcher(path,{method:'POST',credentials:type==='google'?'same-origin':'omit',mode:'same-origin',redirect:'error',cache:'no-store',
    referrerPolicy:'no-referrer',headers,body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
   if(!res.ok||!/^application\/json(?:\s*;|$)/i.test(res.headers.get('Content-Type')||''))throw safeError(type);
   const response=await res.json();
   if(!record(response))throw safeError(type);
   return {status:res.status,response};
  }catch{throw safeError(type);}
 }
 return {
  native:true,
  readActivation(href){
   const u=new URL(href);
   const hash=new URLSearchParams(u.hash.slice(1));
   const sessionId=u.searchParams.get('session_id')||'';
   const activationToken=hash.get('activation_token')||'';
   return u.searchParams.getAll('session_id').length===1&&hash.getAll('activation_token').length===1&&validActivation(sessionId,activationToken)?{sessionId,activationToken}:{sessionId:'',activationToken:''};
  },
  scrubActivation(){
   if(globalThis.location.search||globalThis.location.hash)
    globalThis.history.replaceState(globalThis.history.state,'',globalThis.location.pathname);
  },
  resetStartIntent(){intent=null;},
  async start(fields){
   if(!record(fields)||!['start','business','pro','pro_max'].includes(fields.plano)||!bounded(fields.empresaNome,180)||
      !bounded(fields.adminNome,180)||!bounded(fields.adminEmail,254)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.adminEmail.trim()))throw safeError('start');
   const payload={plano:fields.plano,empresaNome:fields.empresaNome.trim(),adminNome:fields.adminNome.trim(),adminEmail:fields.adminEmail.trim()};
   const identity=JSON.stringify(payload);
   if(intent?.identity!==identity){const key=makeId();if(!uuid.test(key))throw safeError('start');intent={identity,key};}
   const {response}=await request(START,payload,'start',intent.key);
   if(!acceptedUrl(response.checkoutUrl))throw safeError('start');
   return {checkoutUrl:response.checkoutUrl};
  },
  async status({sessionId,activationToken}={}){
   if(!validActivation(sessionId,activationToken))
    throw safeError('status');
   const {status,response}=await request(STATUS,{sessionId,activationToken},'status');
   if((status!==200&&status!==202)||typeof response.provisionado!=='boolean'||(status===202&&response.provisionado))
    throw safeError('status');
   return {provisionado:response.provisionado,empresaCriada:response.provisionado,
    ativacaoDisponivel:!response.provisionado&&response.ativacaoDisponivel===true};
  },
  async startBuyerGoogle({sessionId,activationToken}={}){
   if(!validActivation(sessionId,activationToken))throw safeError('google');
   const {status,response}=await request(BUYER_GOOGLE,{sessionId,activationToken},'google');
   if(status!==200||!googleAuthorize(response.authorizeUrl))throw safeError('google');
   return {authorizeUrl:response.authorizeUrl};
  },
  goToLogin(){globalThis.location.assign('/entrar');},
 };
}
