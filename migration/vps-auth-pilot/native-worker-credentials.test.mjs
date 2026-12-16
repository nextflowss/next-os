import test from 'node:test';
import assert from 'node:assert/strict';
import {readNativeWorkerCredential,workerCredentialModeAllowed} from './native-worker-credentials.mjs';

const dir='/run/credentials/nextos-maintenance.service',uid=1234;
const stat={isFile:()=>true,uid:0,gid:0,mode:0o100440};
const rootDir={isDirectory:()=>true,uid:0,mode:0o40755};

test('worker credential ACL mask works only for existing canonical systemd units',async()=>{
 for(const unit of ['nextos-maintenance','nextos-cycle-drive','nextos-calendar','nextos-drive-provider-check']){
  const dir='/run/credentials/'+unit+'.service', seen=[];
  const inspect=async path=>{seen.push(path);return path===dir?{...rootDir,mode:0o40550}:rootDir;};
  assert.equal(await workerCredentialModeAllowed(dir,stat,uid,inspect),true);
  assert.deepEqual(seen,['/','/run','/run/credentials',dir]);
 }
 const unexpected=async()=>assert.fail('unexpected filesystem inspection');
 for(const [path,change,caller] of [
  ['/tmp/workers',{},uid],[dir+'/',{},uid],[dir+'/../nextos-maintenance.service',{},uid],
  ['/run/credentials/nextos-private.service',{},uid],
  [dir,{},0],[dir,{uid:1234},uid],[dir,{gid:1234},uid],[dir,{mode:0o100444},uid],
  [dir,{mode:0o100640},uid],[dir,{mode:0o104440},uid],[dir,{isFile:()=>false},uid]
 ])assert.equal(await workerCredentialModeAllowed(path,{...stat,...change},caller,unexpected),false);
});

test('worker ACL exception rejects writable, unowned or non-directory path components',async()=>{
 for(const parent of ['/','/run','/run/credentials',dir]){
  for(const invalid of [{mode:0o40775},{mode:0o40757},{uid},{isDirectory:()=>false}]){
   const inspect=async path=>path===parent?{...rootDir,...invalid}:rootDir;
   assert.equal(await workerCredentialModeAllowed(dir,stat,uid,inspect),false);
  }
 }
});

test('worker preserves strict owner-only regular credentials and rejects invalid paths before opening',async()=>{
 const unexpected=async()=>assert.fail('unexpected filesystem inspection');
 assert.equal(await workerCredentialModeAllowed(dir,{...stat,mode:0o100400},uid,unexpected),true);
 assert.equal(await workerCredentialModeAllowed(dir,{...stat,uid,mode:0o100600},uid,unexpected),true);
 assert.equal(await workerCredentialModeAllowed(dir,{...stat,uid:4321,mode:0o100600},uid,unexpected),false);
 assert.equal(await workerCredentialModeAllowed('/tmp/worker',{...stat,mode:0o100400},uid,unexpected),false);
 for(const args of [['/tmp/worker','db-uri',4096],[dir,'../db-uri',4096],[dir,'db-uri',0]]){
  await assert.rejects(readNativeWorkerCredential(...args),/WORKER_CREDENTIAL_INVALID/);
 }
});
