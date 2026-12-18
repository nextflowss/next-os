import {createHash,createPublicKey,createPrivateKey,sign,verify,timingSafeEqual} from 'node:crypto';

const fixed=Object.freeze({
 google:{authorize:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',keys:'https://www.googleapis.com/oauth2/v3/certs',issuer:'https://accounts.google.com',mode:'query',pkce:true},
 microsoft:{authorize:'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',token:'https://login.microsoftonline.com/common/oauth2/v2.0/token',keys:'https://login.microsoftonline.com/common/discovery/v2.0/keys',mode:'query',pkce:true},
 apple:{authorize:'https://appleid.apple.com/auth/authorize',token:'https://appleid.apple.com/auth/token',keys:'https://appleid.apple.com/auth/keys',issuer:'https://appleid.apple.com',mode:'form_post',pkce:false}
});
export const microsoftPersonalTenant='9188040d-6c67-4c5b-b112-36a304b66dad';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const flowValue=/^[A-Za-z0-9_-]{43}$/;
const digest=value=>createHash('sha256').update(value).digest('hex');
const compact=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const invalid=()=>{throw Error('OIDC verification failed');};
const text=(x,max=512)=>typeof x==='string'&&x.length>0&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
function strictDecode(value,max){
 if(typeof value!=='string'||!value.length||value.length>max||!/^[A-Za-z0-9_-]+$/.test(value))invalid();
 const b=Buffer.from(value,'base64url');if(b.toString('base64url')!==value)invalid();return b;
}
function jsonSegment(value,max){try{const x=JSON.parse(strictDecode(value,max).toString('utf8'));if(!plain(x))invalid();return x;}catch{invalid();}}
function tokenParts(token){
 if(typeof token!=='string'||token.length>32768)invalid();
 const p=token.split('.');if(p.length!==3)invalid();
 const header=jsonSegment(p[0],2048),claims=jsonSegment(p[1],24576),signature=strictDecode(p[2],1500);
 if(header.alg!=='RS256'||!text(header.kid,200)||['crit','jku','x5u','jwk'].some(k=>Object.hasOwn(header,k)))invalid();
 return {header,claims,signature,signed:Buffer.from(p[0]+'.'+p[1])};
}
function configProvider(name,value){
 if(!Object.hasOwn(fixed,name)||!plain(value)||!text(value.clientId,255))throw TypeError('Invalid OAuth provider configuration');
 const conf={...fixed[name],name,clientId:value.clientId};
 if(name==='apple'){
  if(!/^[A-Za-z0-9.-]{1,255}$/.test(value.clientId)||!/^[A-Z0-9]{10}$/.test(value.teamId??'')||!/^[A-Z0-9]{10}$/.test(value.keyId??''))throw TypeError('Invalid Apple identifiers');
  let key;try{key=createPrivateKey(value.privateKey);}catch{throw TypeError('Invalid Apple private key');}
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')throw TypeError('Apple ES256 key required');
  return {...conf,teamId:value.teamId,keyId:value.keyId,privateKey:key};
 }
 if(!text(value.clientSecret,2048))throw TypeError('Missing OAuth secret');
 if(name==='microsoft'){
  if(!uuid.test(value.clientId)||!Array.isArray(value.allowedTenants)||!value.allowedTenants.length||value.allowedTenants.length>100||
   value.allowedTenants.some(x=>typeof x!=='string'||!uuid.test(x)))throw TypeError('Explicit Microsoft tenant policy required');
  conf.allowedTenants=new Set(value.allowedTenants.map(x=>x.toLowerCase()));
 }
 return {...conf,clientSecret:value.clientSecret};
}
function appleSecret(config,now){
 const iat=Math.floor(now/1000);
 const data=compact({alg:'ES256',kid:config.keyId})+'.'+compact({iss:config.teamId,iat,exp:iat+300,aud:'https://appleid.apple.com',sub:config.clientId});
 return data+'.'+sign('sha256',Buffer.from(data),{key:config.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
}
async function boundedJson(fetcher,url,options={}){
 const response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json',...options.headers}});
 if(!response.ok||!String(response.headers.get('content-type')??'').toLowerCase().includes('application/json'))invalid();
 const max=131072;if(Number(response.headers.get('content-length'))>max)invalid();
 const reader=response.body?.getReader();if(!reader)invalid();
 const parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)invalid();parts.push(Buffer.from(value));}}
 finally{await reader.cancel().catch(()=>{});}
 let data;try{data=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{invalid();}
 if(!plain(data))invalid();return data;
}
function validIssuer(config,c){
 if(config.name==='microsoft'){
  const tenant=typeof c.tid==='string'?c.tid.toLowerCase():'';
  if(!uuid.test(tenant)||!config.allowedTenants.has(tenant)||c.ver!=='2.0'||c.iss!=='https://login.microsoftonline.com/'+tenant+'/v2.0')invalid();
  return c.iss;
 }
 if(config.name==='google'&&(c.iss===config.issuer||c.iss==='accounts.google.com'))return config.issuer;
 if(c.iss!==config.issuer)invalid();return c.iss;
}
function matchingKeys(config,keys,header,issuer){
 if(!Array.isArray(keys)||keys.length>100)invalid();
 return keys.filter(k=>plain(k)&&k.kid===header.kid&&k.kty==='RSA'&&(!k.use||k.use==='sig')&&(!k.alg||k.alg==='RS256')&&
  (!k.key_ops||(Array.isArray(k.key_ops)&&k.key_ops.includes('verify')))&&text(k.n,1500)&&text(k.e,20)&&
  (config.name!=='microsoft'||k.issuer===issuer||k.issuer==='https://login.microsoftonline.com/{tenantid}/v2.0'));
}
async function verifyIdToken({config,token,flow,fetcher,now,privateProofEmail}){
 const p=tokenParts(token),c=p.claims,issuer=validIssuer(config,c),sec=Math.floor(now/1000);
 const audiences=typeof c.aud==='string'?[c.aud]:c.aud;
 if(!Array.isArray(audiences)||!audiences.length||audiences.length>5||audiences.some(x=>!text(x,255))||!audiences.includes(config.clientId)||
   ((audiences.length>1||c.azp!==undefined)&&c.azp!==config.clientId))invalid();
 if(!Number.isSafeInteger(c.exp)||c.exp<=sec||!Number.isSafeInteger(c.iat)||c.iat>sec+60||c.iat<Math.floor(flow.createdAt/1000)-60||
  (c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>sec+60))||
  !text(c.sub,255)||!text(c.nonce,255)||! /^[a-f0-9]{64}$/.test(flow.nonceHash))invalid();
 if(!timingSafeEqual(Buffer.from(digest(c.nonce),'hex'),Buffer.from(flow.nonceHash,'hex')))invalid();
 const {keys}=await boundedJson(fetcher,config.keys);
 const candidates=matchingKeys(config,keys,p.header,issuer);
 if(candidates.length!==1)invalid();
 let key;try{key=createPublicKey({key:candidates[0],format:'jwk'});}catch{invalid();}
 const length=key.asymmetricKeyDetails?.modulusLength;
 if(key.asymmetricKeyType!=='rsa'||!Number.isInteger(length)||length<2048||length>4096||!verify('RSA-SHA256',p.signed,key,p.signature))invalid();
 if(flow.enrollment||flow.checkout||privateProofEmail){
  if(config.name!=='google'||c.email_verified!==true||!text(c.email,254)||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(c.email))invalid();
  return {issuer,subject:c.sub,verifiedEmail:c.email};
 }
 return {issuer,subject:c.sub};
}
// Fixed issuer endpoints, no discovery URL or key URL accepted from a request.
// Provider secrets are injected by the native host from protected server files.
export function createSocialProtocol({origin,providers,fetcher=fetch,now=Date.now}){
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.origin!==origin||typeof fetcher!=='function')throw TypeError('HTTPS and server HTTP required');
 const configs=new Map(Object.entries(providers??{}).map(([name,config])=>[name,configProvider(name,config)]));
 function redirectUri(provider){return origin+'/auth/callback/'+provider;}
 return {
  availableProviders:Object.freeze([...configs.keys()]),
  authorize(provider,{state,nonce,verifier,enrollment=false,principal=false,privateProof=false,privateProofEmail=false,chooseGoogleAccount=false}){
   const config=configs.get(provider);
   if(!config||typeof principal!=='boolean'||typeof privateProof!=='boolean'||typeof privateProofEmail!=='boolean'||
    (privateProofEmail&&!privateProof)||typeof chooseGoogleAccount!=='boolean'||(chooseGoogleAccount&&(provider!=='google'||enrollment||principal||privateProof))||(principal&&privateProof)||typeof state!=='string'||
    (principal?(provider!=='google'||enrollment||!/^platform\.[A-Za-z0-9_-]{43}$/.test(state)):privateProof?(provider!=='google'||enrollment||!/^proof\.[A-Za-z0-9_-]{43}$/.test(state)):!flowValue.test(state))||
    !flowValue.test(nonce)||!flowValue.test(verifier))invalid();
   const dest=new URL(config.authorize),params={client_id:config.clientId,redirect_uri:redirectUri(provider),response_type:'code',response_mode:config.mode,state,nonce};
   if(enrollment&&provider!=='google')invalid();
   if(provider!=='apple')params.scope=enrollment||privateProofEmail?'openid email':'openid';
   if(enrollment||principal||privateProof||chooseGoogleAccount)params.prompt='select_account';
   if(config.pkce){params.code_challenge=createHash('sha256').update(verifier).digest('base64url');params.code_challenge_method='S256';}
   for(const [k,v] of Object.entries(params))dest.searchParams.set(k,v);
   return dest.href;
  },
  async exchange(provider,{code,flow,privateProofEmail=false}){
   const config=configs.get(provider);
   if(!config||typeof privateProofEmail!=='boolean'||
      (privateProofEmail&&(provider!=='google'||flow?.enrollment||flow?.checkout))||!text(code,4096)||!plain(flow)||flow.provider!==provider||!flowValue.test(flow.verifier)||!Number.isFinite(flow.createdAt)||now()-flow.createdAt>300000||flow.createdAt>now()+1000)invalid();
   const secret=provider==='apple'?appleSecret(config,now()):config.clientSecret;
   const form=new URLSearchParams({grant_type:'authorization_code',client_id:config.clientId,client_secret:secret,code,redirect_uri:redirectUri(provider)});
   if(config.pkce)form.set('code_verifier',flow.verifier);
   const data=await boundedJson(fetcher,config.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form});
   if(Object.hasOwn(data,'error'))invalid();
   // Access and refresh tokens are never persisted, logged or sent to the UI.
   return verifyIdToken({config,token:data.id_token,flow,fetcher,now:now(),privateProofEmail});
  }
 };
}
