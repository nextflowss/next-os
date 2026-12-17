import {createCipheriv,createHmac,randomBytes,randomUUID,ECDH,hkdfSync} from 'node:crypto';
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const hosts=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com']);
function decode(value,length){
 if(typeof value!=='string'||!(/^[A-Za-z0-9_-]+$/).test(value))fail(400,'INVALID_PUSH_KEY');
 const bytes=Buffer.from(value,'base64url');
 if(bytes.length!==length||bytes.toString('base64url')!==value)fail(400,'INVALID_PUSH_KEY');
 return bytes;
}
function p256(value){
 const bytes=decode(value,65);
 if(bytes[0]!==4)fail(400,'INVALID_PUSH_KEY');
 try{ECDH.convertKey(bytes,'prime256v1',undefined,undefined,'uncompressed');}catch{fail(400,'INVALID_PUSH_KEY');}
 return value;
}
function endpoint(value){
 if(typeof value!=='string'||value.length>4096||value!==value.trim())fail(400,'INVALID_PUSH_ENDPOINT');
 let u;try{u=new URL(value);}catch{fail(400,'INVALID_PUSH_ENDPOINT');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||value.includes('#')||!hosts.has(u.hostname)||u.pathname==='/')fail(400,'INVALID_PUSH_ENDPOINT');
 return u.href;
}
export function normalizePushRequest(body){
 if(!plain(body)||body.operation!=='native_push'||!id(body.empresaId)||!['config','subscribe','unsubscribe'].includes(body.pushOperation))fail(400,'INVALID_PUSH_REQUEST');
 const base=['operation','empresaId','pushOperation'],op=body.pushOperation;
 const allowed=op==='subscribe'?[...base,'subscription','userAgent','platform']:op==='unsubscribe'?[...base,'endpoint']:base;
 if(Object.keys(body).some(k=>!allowed.includes(k)))fail(400,'INVALID_PUSH_REQUEST');
 if(op==='config')return {...body};
 if(op==='unsubscribe')return {...body,endpoint:endpoint(body.endpoint)};
 const s=body.subscription;
 if(!plain(s)||!plain(s.keys)||Object.keys(s).some(k=>!['endpoint','expirationTime','keys'].includes(k))||Object.keys(s.keys).some(k=>!['p256dh','auth'].includes(k)))fail(400,'INVALID_PUSH_REQUEST');
 if(s.expirationTime!=null&&(!Number.isSafeInteger(s.expirationTime)||s.expirationTime<=Date.now()))fail(400,'INVALID_PUSH_REQUEST');
 decode(s.keys.auth,16);
 return {operation:'native_push',empresaId:body.empresaId,pushOperation:op,subscription:{endpoint:endpoint(s.endpoint),keys:{p256dh:p256(s.keys.p256dh),auth:s.keys.auth}}};
}
export function createNativePushRegistry({key,publicKey,optOutOnly=false}={}){
 if(!Buffer.isBuffer(key)||key.length!==32)throw TypeError('Dedicated push encryption key required');
 if(typeof optOutOnly!=='boolean'||(optOutOnly&&publicKey!==undefined))throw TypeError('Invalid push registration mode');
 if(!optOutOnly){try{p256(publicKey);}catch{throw TypeError('Valid VAPID public key required');}}
 const encryptionKey=Buffer.from(hkdfSync('sha256',key,Buffer.alloc(0),'nextos-push-encryption-v1',32));
 const lookupKey=Buffer.from(hkdfSync('sha256',key,Buffer.alloc(0),'nextos-push-lookup-v1',32));
 const digest=value=>createHmac('sha256',lookupKey).update(value).digest('hex');
 return {async execute({db,scope,body}){
  const company=scope.company.id,identity=scope.user.id;
  if(company!==body.empresaId||!id(identity))fail(403,'FORBIDDEN');
  // Recovery-only instances intentionally ignore enrollment gates: even a true
  // gate cannot enroll devices until a separate delivery runtime is reviewed.
  const gate=optOutOnly?null:await db.query('SELECT enabled FROM nextos_native.push_gate WHERE company_id=$1',[company]);
  const enabled=gate?.rows.length===1&&gate.rows[0].enabled===true;
  if(body.pushOperation==='config')return {configured:enabled,publicKey:enabled?publicKey:'',canUnsubscribe:true};
  if(body.pushOperation==='subscribe'&&!enabled)fail(503,'PUSH_NOT_READY');
  if(body.pushOperation==='unsubscribe'){
   const result=await db.query('UPDATE nextos_native.push_subscription SET active=false,disabled_at=now(),last_seen_at=now() WHERE company_id=$1 AND identity_id=$2 AND endpoint_hash=$3 AND active',[company,identity,digest(body.endpoint)]);
   return {ok:true,updated:result.rowCount};
  }
  const hash=digest(body.subscription.endpoint);
  const count=await db.query('SELECT count(*)::int AS n FROM nextos_native.push_subscription WHERE company_id=$1 AND identity_id=$2 AND active AND endpoint_hash<>$3',[company,identity,hash]);
  if(count.rows[0]?.n>=20)fail(409,'PUSH_DEVICE_LIMIT');
  const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey,nonce);
  cipher.setAAD(Buffer.from(JSON.stringify([company,identity,hash])));
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(body.subscription),'utf8'),cipher.final()]);
  const result=await db.query(`INSERT INTO nextos_native.push_subscription(subscription_id,company_id,identity_id,endpoint_hash,encrypted_subscription,nonce,auth_tag)
   VALUES($1,$2,$3,$4,$5,$6,$7)
   ON CONFLICT(endpoint_hash) DO UPDATE SET encrypted_subscription=excluded.encrypted_subscription,nonce=excluded.nonce,auth_tag=excluded.auth_tag,active=true,disabled_at=NULL,last_seen_at=now()
   WHERE push_subscription.company_id=excluded.company_id AND push_subscription.identity_id=excluded.identity_id RETURNING subscription_id::text`,[randomUUID(),company,identity,hash,encrypted,nonce,cipher.getAuthTag()]);
  if(result.rowCount!==1)fail(409,'PUSH_DEVICE_ALREADY_BOUND');
  return {ok:true,subscriptionId:result.rows[0].subscription_id};
 }};
}
