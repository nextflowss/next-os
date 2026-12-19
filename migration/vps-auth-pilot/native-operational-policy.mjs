import {createPublicKey,verify} from 'node:crypto';

const domain=Buffer.from('nextos.native-operational-policy.v1\0');
const own=(value,fields)=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype&&
 Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const projectPieceMetadataOperation='piece.project_metadata';
export const cyclePieceMetadataOperation='piece.cycle_metadata';
const roleFor={'agenda.internal.create':['admin','producao'],'contract.internal_note':['admin'],[projectPieceMetadataOperation]:['admin','producao'],[cyclePieceMetadataOperation]:['admin']};
const maxWindow=30*24*60*60;
const error=()=>new Error('NATIVE_OPERATIONAL_POLICY_INVALID');
function decode(text,max){
 if(typeof text!=='string'||!text||text.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(text))throw error();
 const bytes=Buffer.from(text,'base64url');
 if(bytes.length>max||bytes.toString('base64url')!==text)throw error();
 return bytes;
}
// The signing key stays offline; the application receives only a trusted
// public key from a systemd credential, never from the policy or HTTP client.
export function openNativeOperationalPolicy({envelope,verifyKey,origin,database,now=Date.now}){
 if(origin!=='https://www.nextflowss.com'||database!=='nextos_migration_p0_20261216'||
  typeof verifyKey!=='string'||verifyKey.length>1024||!verifyKey.startsWith('-----BEGIN PUBLIC KEY-----')||typeof now!=='function'||
  !own(envelope,['payload','signature']))throw error();
 const bytes=decode(envelope.payload,12288),sig=decode(envelope.signature,64);
 let key,policy;
 try{
  key=createPublicKey(verifyKey);
  if(key.asymmetricKeyType!=='ed25519'||sig.length!==64||!verify(null,Buffer.concat([domain,bytes]),key,sig))throw error();
  const json=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  policy=JSON.parse(json);
  if(JSON.stringify(policy)!==json)throw error();
 }catch{throw error();}
 if(!own(policy,['version','origin','database','startsAt','expiresAt','grants'])||policy.version!==1||
   policy.origin!==origin||policy.database!==database||!Number.isSafeInteger(policy.startsAt)||
   !Number.isSafeInteger(policy.expiresAt)||policy.startsAt<=0||policy.expiresAt<=policy.startsAt||
   policy.expiresAt-policy.startsAt>maxWindow||!Array.isArray(policy.grants)||!policy.grants.length||policy.grants.length>40)
  throw error();
 const grants=new Map();
 for(const g of policy.grants){
  const cycleRequired=g?.operation===cyclePieceMetadataOperation;
  const targetRequired=cycleRequired||g?.operation===projectPieceMetadataOperation;
  if(!own(g,['companyId','identityId','profileId','profileDigest','role','operation',...(targetRequired?['pieceId']:[]),...(cycleRequired?['cycleId']:[])])||
    ![g.companyId,g.identityId,g.profileId].every(id)||!digest(g.profileDigest)||!Object.hasOwn(roleFor,g.operation)||
    !roleFor[g.operation].includes(g.role)||(targetRequired&&!id(g.pieceId))||(cycleRequired&&!id(g.cycleId)))throw error();
  const key=JSON.stringify([g.companyId,g.identityId,g.profileId,g.operation,...(targetRequired?[g.pieceId]:[]),...(cycleRequired?[g.cycleId]:[])]);
  if(grants.has(key))throw error();
  grants.set(key,Object.freeze({...g}));
 }
 const lookup=({companyId,identityId,profileId,role,operation,pieceId,cycleId})=>{
  const t=Math.floor(now()/1000);
  if(!Number.isSafeInteger(t)||t<policy.startsAt||t>=policy.expiresAt)return null;
  const cycleRequired=operation===cyclePieceMetadataOperation;
  const targetRequired=cycleRequired||operation===projectPieceMetadataOperation;
  if(cycleRequired?!id(cycleId):cycleId!==undefined)return null;
  if(targetRequired?!id(pieceId):pieceId!==undefined)return null;
  const grant=grants.get(JSON.stringify([companyId,identityId,profileId,operation,...(targetRequired?[pieceId]:[]),...(cycleRequired?[cycleId]:[])]));
  return grant&&grant.role===role?grant:null;
 };
 return Object.freeze({lookup});
}
