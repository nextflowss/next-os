import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {parsePrivateSettings} from './native-private-runtime.mjs';
import {createPrivatePlatformMtls} from './native-private-platform-mtls.mjs';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const base={database:'nextos_migration_authqa',port:18443};
const grantId='00000000-0000-4000-8000-000000000001';
const approvalRef='00000000-0000-4000-8000-000000000002';
const raw=Buffer.from('fixture client certificate bytes, injected behind TLS acceptance');
const origin='https://nextflowss.com';

test('private activation is off by default and cannot coexist with ordinary first access or sandbox',()=>{
 assert.equal(parsePrivateSettings(base).privatePlatformActivation,undefined);
 const settings={...base,platformPrincipal:true,googleOnly:true,privatePlatformActivation:true};
 assert.equal(parsePrivateSettings(settings).privatePlatformActivation,true);
 const pinned={...settings,privatePlatformOrigin:'https://www.nextflowss.com'};
 assert.equal(parsePrivateSettings(pinned).privatePlatformOrigin,pinned.privatePlatformOrigin);
 assert.throws(()=>parsePrivateSettings({...base,privatePlatformOrigin:pinned.privatePlatformOrigin}));
 for(const bad of [{platformPrincipal:false},{googleOnly:false},{firstAccess:true},{salesSandbox:true},{privatePlatformActivation:'true'},{privatePlatformOrigin:'https://www.nextflowss.com/'},{privatePlatformOrigin:'https://invalid.example'}])
  assert.throws(()=>parsePrivateSettings({...settings,...bad}),/PRIVATE_RUNTIME_CONFIG_INVALID/);
});

test('the exact reviewed mTLS browser and live approval are both required',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'nextos-test-private-ca-'));
 try{
  const ca=join(dir,'ca.pem');
  const generated=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN=Test private client CA',
   '-addext','basicConstraints=critical,CA:TRUE','-days','1','-keyout',join(dir,'ca.key'),'-out',ca],{stdio:'pipe'});
  assert.equal(generated.status,0);
  const authorization={approvalRef,clientCa:readFileSync(ca,'utf8'),clientFingerprint:createHash('sha256').update(raw).digest('hex')};
  let armed=false,calls=0;
  const issuerPool={async query(sql,params){calls++;assert.match(sql,/is_principal_digest_nomination_armed/);assert.deepEqual(params,[grantId,approvalRef]);return {rows:[{armed}]};}};
  const mtls=createPrivatePlatformMtls({origin,authorization,issuerPool,grantId});
  assert.equal(mtls.tls.requestCert,true);
  assert.equal(mtls.tls.rejectUnauthorized,true);
  assert.throws(()=>createPrivatePlatformMtls({origin:'https://example.test',authorization,issuerPool,grantId}));
  const req={headers:{host:'nextflowss.com'},socket:{encrypted:true,authorized:true,remoteAddress:'127.0.0.1',
   servername:'nextflowss.com',getPeerX509Certificate:()=>({ca:false,raw})}};
  const ref=mtls.capability.resolveReviewedBrowser(req);
  assert.match(ref,/^[A-Za-z0-9_-]{43}$/);
  const www=createPrivatePlatformMtls({origin:'https://www.nextflowss.com',authorization,issuerPool,grantId});
  assert.equal(www.capability.resolveReviewedBrowser(req),null);
  const wwwRef=www.capability.resolveReviewedBrowser({...req,headers:{host:'www.nextflowss.com'},socket:{...req.socket,servername:'www.nextflowss.com'}});
  assert.match(wwwRef,/^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(wwwRef,ref);
  assert.equal(await www.capability.hasArmedApproval(ref),false);
  for(const socket of [{encrypted:false},{authorized:false},{remoteAddress:'192.0.2.100'},{servername:'www.nextflowss.com'},
    {getPeerX509Certificate:()=>({ca:false,raw:Buffer.from('wrong leaf')})},{getPeerX509Certificate:()=>({ca:true,raw})}])
   assert.equal(mtls.capability.resolveReviewedBrowser({...req,socket:{...req.socket,...socket}}),null);
  for(const headers of [{authorization:'Bearer fake'},{forwarded:'for=127.0.0.1'},{'x-forwarded-for':'127.0.0.1'},{host:'www.nextflowss.com'}])
   assert.equal(mtls.capability.resolveReviewedBrowser({...req,headers:{...req.headers,...headers}}),null);
  assert.equal(await mtls.capability.hasArmedApproval('wrong'),false);
  assert.equal(calls,0);
  assert.equal(await mtls.capability.hasArmedApproval(ref),false);
  armed=true;
  assert.equal(await mtls.capability.hasArmedApproval(ref),true);
  armed=false;
  assert.equal(await mtls.capability.hasArmedApproval(ref),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
