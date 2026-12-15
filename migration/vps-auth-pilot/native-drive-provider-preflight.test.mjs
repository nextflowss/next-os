import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkDriveProvider} from './native-drive-provider-preflight.mjs';
import {createGoogleDriveCredentialResolver} from './native-worker-tick.mjs';

const target={companyId:'qa-company',credentialRef:'qa-drive',expectedPermissionId:'qa-google-user',rootFolderId:'qa-private-root'};
const token='fixture-access-only';
function fixture({user=target.expectedPermissionId,storageQuota={usage:'58200000000',limit:'214748364800'},
 owner=target.companyId,acl=[{id:target.expectedPermissionId,type:'user',role:'owner'}],aboutStatus=200,rootStatus=200}={}){
 const seen=[];
 const fetchImpl=async(input,init)=>{
  const url=new URL(input);seen.push([url.pathname,init.method]);assert.equal(init.redirect,'error');assert.ok(init.signal);
  if(url.hostname==='oauth2.googleapis.com'){
   assert.equal(url.pathname,'/token');assert.equal(init.method,'POST');
   return Response.json({access_token:token,token_type:'Bearer',expires_in:3600,scope:'https://www.googleapis.com/auth/drive.file'});
  }
  assert.equal(url.hostname,'www.googleapis.com');assert.equal(init.method,'GET');
  assert.equal(init.headers.Authorization,'Bearer '+token);
  if(url.pathname==='/drive/v3/about'){
   assert.equal(url.searchParams.get('fields'),'user(permissionId),storageQuota(limit,usage)');
   return Response.json({user:{permissionId:user},storageQuota},{status:aboutStatus});
  }
  if(url.pathname.endsWith('/permissions'))return Response.json({permissions:acl});
  return Response.json({id:target.rootFolderId,mimeType:'application/vnd.google-apps.folder',trashed:false,
   appProperties:{nextos_company_id:owner}},{status:rootStatus});
 };
 const resolver=createGoogleDriveCredentialResolver([{companyId:target.companyId,credentialRef:target.credentialRef,
  clientId:'fixture-client',clientSecret:'fixture-secret',refreshToken:'fixture-refresh'}],{fetchImpl});
 return {seen,run:(t=target)=>checkDriveProvider({target:t,getAccessToken:resolver,fetchImpl})};
}
test('runs actual resolver with fixture OAuth and only read-only provider checks; logs no identity or values',async()=>{
 const {seen,run}=fixture();const r=await run();
 assert.deepEqual(r,{kind:'drive',status:'provider_checked',identityVerified:true,quotaAvailable:true,rootVerified:true,uploadVerified:false,activated:false});
 assert.deepEqual(seen,[['/token','POST'],['/drive/v3/about','GET'],['/drive/v3/files/qa-private-root','GET'],['/drive/v3/files/qa-private-root/permissions','GET']]);
 assert.doesNotMatch(JSON.stringify(r),/fixture|qa-private|qa-google|214748/);
});
test('wrong account, unavailable OAuth and full or unknown quota stop before touching folder metadata',async()=>{
 for(const [setup,follow,code,wanted] of [
  [{user:'other'},target,'DRIVE_PREFLIGHT_ACCOUNT',2],
  [{storageQuota:{usage:'200',limit:'200'}},target,'DRIVE_PREFLIGHT_QUOTA_FULL',2],
  [{storageQuota:{usage:'200'}},target,'DRIVE_PREFLIGHT_QUOTA_UNKNOWN',2],
  [{aboutStatus:403},target,'DRIVE_PREFLIGHT_PROVIDER',2],
  [{},{...target,credentialRef:'not-that-credential'},'DRIVE_PREFLIGHT_OAUTH',0],
  [{},{...target,rootFolderId:'https://outside.invalid/'},'DRIVE_PREFLIGHT_CONFIG',0],
 ]){
  const {run,seen}=fixture(setup);await assert.rejects(run(follow),{code});assert.equal(seen.length,wanted);
 }
});
test('wrong, missing or broadly shared company root does not pass',async()=>{
 for(const setup of [{owner:'other'},{owner:null},{rootStatus:404},{acl:[{type:'anyone',role:'reader'}]},{acl:[]},{acl:[{id:target.expectedPermissionId,type:'user',role:'reader'}]}])
  await assert.rejects(fixture(setup).run(),{code:'DRIVE_PREFLIGHT_ROOT'});
});
