import {createPublicKey,verify} from 'node:crypto';
export const publicStagingOrigin='https://homologacao-nextos.digital-nextstudio.tech';
const parse64=input=>JSON.parse(Buffer.from(input,'base64url').toString('utf8'));
const own=(v,k)=>Object.hasOwn(v,k)?v[k]:undefined;

export function stageAccessVerifier({issuer,audience,email,fetchKeys=fetch,clock=Date.now}){
  if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer??'')||
      !/^[a-f0-9]{64}$/i.test(audience??'')||!/^\S+@\S+$/.test(email??'')) throw Error('Dedicated Access configuration required');
  let keys=new Map(), validUntil=0, refreshing;
  async function refresh(){
    const response=await fetchKeys(issuer+'/cdn-cgi/access/certs',{signal:AbortSignal.timeout(3500),redirect:'error'});
    if(!response.ok) throw Error('Access keys unavailable');
    const payload=await response.json();
    if(!Array.isArray(payload.keys)||payload.keys.length<1||payload.keys.length>20) throw Error('Invalid Access keys');
    const next=new Map();
    for(const k of payload.keys){
      if(k.kty==='RSA' && (!k.alg||k.alg==='RS256') && typeof k.kid==='string' && !next.has(k.kid))
        next.set(k.kid,createPublicKey({key:k,format:'jwk'}));
    }
    if(!next.size)throw Error('No Access keys');
    keys=next;validUntil=clock()+5*60*1000;
  }
  return async (token)=>{
    try{
      if(typeof token!=='string'||token.length>8192||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))return false;
      const [h,p,s]=token.split('.');
      const header=parse64(h), claims=parse64(p),now=Math.floor(clock()/1000);
      if(own(header,'alg')!=='RS256'||typeof own(header,'kid')!=='string'||
        own(claims,'iss')!==issuer||!Array.isArray(own(claims,'aud'))||!claims.aud.includes(audience)||
        String(own(claims,'email')??'').toLowerCase()!==email.toLowerCase()||!Number.isSafeInteger(claims.exp)||claims.exp<=now||
        (claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>now)))return false;
      if(clock()>=validUntil){
        if(!refreshing)refreshing=refresh().finally(()=>{refreshing=undefined;});
        await refreshing;
      }
      const key=keys.get(header.kid);
      return Boolean(key&&verify('RSA-SHA256',Buffer.from(h+'.'+p),key,Buffer.from(s,'base64url')));
    }catch{return false;}
  };
}
