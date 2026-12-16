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
  if(entry.kind==='client'?((scope.version!==undefined&&scope.version!==entry.version)||scope.documentId!==undefined||scope.documentHash!==undefined):
   entry.version!==scope.version||entry.documentId!==scope.documentId||entry.documentHash!==scope.documentHash)return null;
  try {
   const bytes=await readObject(objectId,entry.byteLength);
   if(!Buffer.isBuffer(bytes)||bytes.length!==entry.byteLength||bytes.subarray(0,5).toString('ascii')!=='%PDF-'||hash(bytes)!==entry.sha256)
    return null;
   return Buffer.from(bytes);
  } catch {return null;}
 };
}
// Root-owned mount in the runtime. The optional owner parameter is for disposable tests.
export async function openPrivatePdfDirectory(root,{owner=0}={}){
 if(process.platform!=='linux'||typeof root!=='string'||!isAbsolute(root)||!Number.isSafeInteger(owner)||owner<0)throw invalid();
 const parts=root.split('/').slice(1);
 if(!parts.length||parts.some(p=>!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}$/.test(p)))throw invalid();
 const dirFlags=constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW;
 let dir=await open('/',dirFlags);
 try{
  for(const [i,part] of parts.entries()){
   const child=await open('/proc/self/fd/'+dir.fd+'/'+part,dirFlags);
   await dir.close();dir=child;
   const info=await dir.stat(),last=i===parts.length-1;
   if(!info.isDirectory()||(!last&& ![0,owner].includes(info.uid))||(last&&info.uid!==owner)
     || (info.mode&(last?0o027:0o022))!==0)throw invalid();
  }
 }catch(error){await dir.close();throw error;}
 async function readFile(name,max,exact){
  if(dir.fd<0)return null;
  const file=await open('/proc/self/fd/'+dir.fd+'/'+name,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const before=await file.stat();
   if(!before.isFile()||before.uid!==owner||(before.mode&0o027)!==0||before.nlink!==1
    ||before.size<1||before.size>max||(exact!==undefined&&before.size!==exact))return null;
   const data=Buffer.alloc(before.size+1);
   let used=0;
   while(used<data.length){
    const {bytesRead}=await file.read(data,used,data.length-used,used);
    if(!bytesRead)break;
    used+=bytesRead;
   }
   const after=await file.stat();
   return used===before.size&&after.size===before.size&&after.mtimeMs===before.mtimeMs&&after.ctimeMs===before.ctimeMs
     ?data.subarray(0,before.size):null;
  }finally{await file.close();}
 }
 return {
  async readObject(objectId,size){
   if(!sha(objectId)||!Number.isSafeInteger(size)||size<5||size>maxBytes)return null;
   return readFile(objectId+'.pdf',maxBytes,size);
  },
  loadManifest:()=>readFile('manifest.json',2*1024*1024),
  close:()=>dir.close()
 };
}
export async function openPrivatePortalPdfStore(root){
 const directory=await openPrivatePdfDirectory(root);
 try {
  const raw=await directory.loadManifest();
  const entries=raw&&JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  if(!Array.isArray(entries)||entries.length===0)throw invalid();
  return {readPrivatePdf:createPrivatePdfReader(entries,directory.readObject),close:directory.close};
 }catch{await directory.close();throw invalid();}
}
