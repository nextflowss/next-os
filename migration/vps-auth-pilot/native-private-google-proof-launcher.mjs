// Composition for the standalone proof-only listener; never the public runtime.
import {createNativeSocialHttp} from './native-social-http.mjs';
import {createSocialProtocol} from './native-social-protocol.mjs';
import {setupReviewedPrivateGoogleProof} from './native-private-google-proof-store.mjs';

export const privateProofOrigin='https://nextflowss.com';
const invalid=()=>Error('PRIVATE_PROOF_SERVICE_INVALID');
const baseDb=/^nextos_proof_[a-z0-9_]{1,42}$/;
const nominalDb=/^nextos_proof_nominal_[a-z0-9_]{1,34}$/;
const opaque=/^[A-Za-z0-9_-]{43}$/;
const maxReviewMs=20*60*1000;
const matches=(value,rule)=>typeof value==='string'&&rule.test(value);
const exact=(row,names)=>row!==null&&typeof row==='object'&&!Array.isArray(row)&&
 Object.keys(row).length===names.length&&names.every(k=>Object.hasOwn(row,k));
export function parseStandaloneProofSettings(value){
 const nominal=exact(value,['database','port','nominalProof'])&&value.nominalProof===true;
 if((!nominal&&!exact(value,['database','port']))||!matches(value.database,baseDb)||
  nominal!==matches(value.database,nominalDb)||!Number.isInteger(value.port)||
  value.port<1024||value.port>65535)throw invalid();
 return Object.freeze({database:value.database,port:value.port,...(nominal?{nominalProof:true}:{})});
}
// The standalone service calls this with an independently reviewed secret
// credential, never a route payload or an ordinary staff account. The address
// remains in this process, not SQL, and is bound to one immutable short review.
export function createStandaloneNominalResolver(context,{now=Date.now}={}){
 if(!exact(context,['channelRef','reviewRef','expectedAddress','reviewedAtMs','expiresAtMs'])||
  !matches(context.channelRef,opaque)||!matches(context.reviewRef,opaque)||
  typeof context.expectedAddress!=='string'||context.expectedAddress.length>254||
  context.expectedAddress!==context.expectedAddress.trim()||
  !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(context.expectedAddress)||
  !Number.isSafeInteger(context.reviewedAtMs)||!Number.isSafeInteger(context.expiresAtMs)||
  context.expiresAtMs<=context.reviewedAtMs||context.expiresAtMs-context.reviewedAtMs>maxReviewMs||
  typeof now!=='function')throw invalid();
 const {channelRef,reviewRef,expectedAddress,reviewedAtMs,expiresAtMs}=context;
 const isCurrent=()=>{const tick=now();return Number.isSafeInteger(tick)&&reviewedAtMs<=tick&&tick<expiresAtMs;};
 if(!isCurrent())throw invalid();
 return async requested=>requested?.channelRef===channelRef&&requested?.reviewRef===reviewRef&&isCurrent()
  ?{channelRef,reviewRef,expectedAddress}:null;
}

export async function createStandaloneProofHandler({settings,pool,google,reviewedNominalContext,fetcher,now=Date.now}={}){
 const config=parseStandaloneProofSettings(settings);
 const nominal=config.nominalProof===true;
 if(!nominal&&reviewedNominalContext!==undefined)throw invalid();
 const resolveNominalAddress=nominal?createStandaloneNominalResolver(reviewedNominalContext,{now}):undefined;
 const capabilities=await setupReviewedPrivateGoogleProof({pool,database:config.database,resolveNominalAddress});
 const refuse=async()=>{throw invalid();};
 return createNativeSocialHttp({origin:privateProofOrigin,
  protocol:createSocialProtocol({origin:privateProofOrigin,providers:{google},now,...(fetcher===undefined?{}:{fetcher})}),
  ...capabilities,proofOnly:true,store:{grantFederatedSession:refuse},revokeSessionHash:refuse,record:async()=>{},now});
}
