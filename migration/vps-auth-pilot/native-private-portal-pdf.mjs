// Reads reconciled immutable PDF artifacts only. Existing PostgreSQL resolver must authorize first.
import {createHash} from 'node:crypto';
import {open,constants} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const maxBytes=12*1024*1024;
const kinds=['client','contract','receipt'];
const invalid=()=>Error('PRIVATE_PDF_MANIFEST_INVALID');
function tuple(x){
 if(!x||!sha(x.linkHash)||!id(x.empresaId)||!id(x.clientId)||!['cycle','project'].includes(x.scopeType)||!id(x.scopeId)||
    !kinds.includes(x.kind)||!id(x.version)||!sha(x.sha256)||!Number.isSafeInteger(x.byteLength)||x.byteLength<5||x.byteLength>maxBytes)
  throw invalid();
 if(x.kind==='client'?(x.documentId!==undefined||x.documentHash!==undefined):(!id(x.documentId)||!sha(x.documentHash)))
  throw invalid();
 return [x.linkHash,x.empresaId,x.clientId,x.scopeType,x.scopeId,x.kind,x.version,x.documentId??null,x.documentHash??null,x.sha256,x.byteLength];
}
export function derivePrivatePdfObjectId(entry){
 return hash(JSON.stringify(['nextos-portal-private-pdf-v1',...tuple(entry)]));
}
export function createPrivatePdfReader(entries,readObject){
 if(!Array.isArray(entries)||entries.length>10000||typeof readObject!=='function')throw invalid();
 const objects=new Map(),scopes=new Set();
 for(const input of entries){
  const entry={...input};
  if(Object.keys(entry).some(k=>!['objectId','linkHash','empresaId','clientId','scopeType','scopeId','kind','version','documentId','documentHash','sha256','byteLength'].includes(k))
   ||entry.objectId!==derivePrivatePdfObjectId(entry)||objects.has(entry.objectId))throw invalid();
  const unique=JSON.stringify([entry.linkHash,entry.empresaId,entry.clientId,entry.scopeType,entry.scopeId,entry.kind,entry.documentId??null,entry.version]);
  if(scopes.has(unique))throw invalid();scopes.add(unique);
  objects.set(entry.objectId,Object.freeze(entry));
 }
 return async(objectId,scope)=>{
  if(!sha(objectId)||!scope)return null;
  const entry=objects.get(objectId);
  if(!entry||!['linkHash','empresaId','clientId','scopeType','scopeId','kind'].every(k=>entry[k]===scope[k]))return null;
  if(entry.kind==='client'?(scope.version!==undefined||scope.documentId!==undefined||scope.documentHash!==undefined):
   entry.version!==scope.version||entry.documentId!==scope.documentId||entry.documentHash!==scope.documentHash)return null;
  try {
   const bytes=await readObject(objectId,entry.byteLength);
   if(!Buffer.isBuffer(bytes)||bytes.length!==entry.byteLength||bytes.subarray(0,5).toString('ascii')!=='%PDF-'||hash(bytes)!==entry.sha256)
    return null;
   return Buffer.from(bytes);
  } catch {return null;}
 };
}
// Linux service only. Pin an owner-private directory once; direct children are immutable,
// regular owner-private files named by the derived object ID plus ".pdf". No runtime writes.
export async function openPrivatePdfDirectory(root,{uid=process.getuid?.()}={}){
 if(process.platform!=='linux'||typeof root!=='string'||!isAbsolute(root)||!Number.isSafeInteger(uid))throw invalid();
 const dir=await open(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 let owner;
 try{
  const info=await dir.stat();
  if(!info.isDirectory()||![0,uid].includes(info.uid)||(info.mode&0o077)!==0)throw invalid();
  owner=info.uid;
 }catch(error){await dir.close();throw error;}
 return {
  async readObject(objectId,size){
   if(!sha(objectId)||!Number.isSafeInteger(size)||size<5||size>maxBytes||dir.fd<0)return null;
   const file=await open('/proc/self/fd/'+dir.fd+'/'+objectId+'.pdf',constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   try{
    const before=await file.stat();
    if(!before.isFile()||before.uid!==owner||(before.mode&0o077)!==0||before.nlink!==1||before.size!==size)return null;
    const data=Buffer.alloc(size+1);
    let used=0;
    while(used<data.length){
     const {bytesRead}=await file.read(data,used,data.length-used,used);
     if(!bytesRead)break;
     used+=bytesRead;
    }
    const after=await file.stat();
    return used===size&&after.size===size&&after.mtimeMs===before.mtimeMs&&after.ctimeMs===before.ctimeMs?data.subarray(0,size):null;
   }finally{await file.close();}
  },
  close:()=>dir.close()
 };
}
