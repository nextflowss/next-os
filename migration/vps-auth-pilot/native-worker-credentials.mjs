import {lstat,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';

const workerCredentialDirectories=new Set([
 '/run/credentials/nextos-maintenance.service',
 '/run/credentials/nextos-cycle-drive.service',
 '/run/credentials/nextos-calendar.service',
 '/run/credentials/nextos-drive-provider-check.service',
 '/run/credentials/nextos-calendar-provider-check.service'
]);
const credentialNames=new Set(['db-uri','google-credentials','drive-target','calendar-target']);
const invalid=()=>Error('WORKER_CREDENTIAL_INVALID');

export async function workerCredentialModeAllowed(dir,stat,uid,inspectDirectory=lstat){
 if(!workerCredentialDirectories.has(dir)||!Number.isInteger(uid)||uid<=0||
    !stat.isFile()||![0,uid].includes(stat.uid))return false;
 if((stat.mode&0o077)===0)return true;
 // systemd's ACL gives the service UID read access. stat reports its ACL
 // mask as group-read; permit that exact mask only on a root-controlled mount.
 if(stat.uid!==0||stat.gid!==0||(stat.mode&0o7777)!==0o440)return false;
 for(const path of ['/','/run','/run/credentials',dir]){
  const parent=await inspectDirectory(path);
  if(!parent.isDirectory()||parent.uid!==0||(parent.mode&0o022)!==0)return false;
 }
 return true;
}

export async function readNativeWorkerCredential(dir,name,max){
 const uid=process.getuid?.();
 if(!workerCredentialDirectories.has(dir)||!credentialNames.has(name)||
    !Number.isInteger(max)||max<1||!Number.isInteger(uid)||uid<=0)throw invalid();
 const file=await open(join(dir,name),constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const stat=await file.stat();
  if(stat.size<1||stat.size>max||!(await workerCredentialModeAllowed(dir,stat,uid)))throw invalid();
  return await file.readFile('utf8');
 }finally{await file.close();}
}
