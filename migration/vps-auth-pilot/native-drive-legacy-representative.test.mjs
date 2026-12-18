import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkDriveLegacyRepresentative} from './native-drive-legacy-representative.mjs';

const target={companyId:'company-one',credentialRef:'qa-drive-credential',expectedPermissionId:'owner-perm',rootFolderId:'legacy-root'};
const owner={id:target.expectedPermissionId,type:'user',role:'owner'};
const root={id:target.rootFolderId,mimeType:'application/vnd.google-apps.folder',trashed:false,isAppAuthorized:true,
 appProperties:{nextos_company_id:target.companyId}};
const file={id:'legacy-file',mimeType:'video/mp4',parents:[root.id],trashed:false,isAppAuthorized:true,
 capabilities:{canDownload:true,canShare:false}};
function fixture({
 rootDetail={},fileDetail={},fileStatus=200,account=owner.id,rootEffective=[owner],fileEffective=[owner],
 filePage2,approvedUserPermissionIds,representativeFileId=file.id,
}={}){
 const requests=[],scopes=[];
 const fetchImpl=async(input,init)=>{
  const u=new URL(input);requests.push({origin:u.origin,path:u.pathname,q:u.searchParams,method:init.method,redirect:init.redirect});
  const p=u.pathname;
  if(p.endsWith('/about'))return Response.json({user:{permissionId:account},storageQuota:{usage:'2',limit:'10'}});
  if(p===('/drive/v3/files/'+root.id))return Response.json(u.searchParams.get('fields').includes('isAppAuthorized')?{...root,...rootDetail}:root);
  if(p===('/drive/v3/files/'+root.id+'/permissions'))return Response.json({
   permissions:u.searchParams.get('fields').includes('permissionDetails')?rootEffective:[owner],
  });
  if(p===('/drive/v3/files/'+file.id))return Response.json({...file,...fileDetail},{status:fileStatus});
  if(p===('/drive/v3/files/'+file.id+'/permissions'))return Response.json(u.searchParams.has('pageToken')?
   {permissions:filePage2??[]}:{permissions:fileEffective,...(filePage2?{nextPageToken:'next'}:{})});
  throw Error('unexpected');
 };
 const getAccessToken=async scope=>{scopes.push(scope);return {...scope,accessToken:'volatile-fixture-only'};};
 return {requests,scopes,run:()=>checkDriveLegacyRepresentative({target,getAccessToken,fetchImpl,approvedUserPermissionIds,representativeFileId})};
}
test('checks the exact root and direct child; no write, media fetch, credential leak or activation',async()=>{
 const {run,scopes,requests}=fixture({approvedUserPermissionIds:['reviewed-member'],filePage2:[
  {id:'reviewed-member',type:'user',role:'reader',permissionDetails:[{inherited:true}]},
 ]});
 const r=await run();
 assert.equal(r.rootAppAuthorized,true);assert.equal(r.childAppAuthorized,true);
 assert.equal(r.childPrivateAclVerified,true);assert.equal(r.childDownloadCapability,true);assert.equal(r.childShareCapability,false);
 assert.equal(r.bytesDownloaded,false);assert.equal(r.uploadVerified,false);assert.equal(r.activated,false);
 assert.doesNotMatch(JSON.stringify(r),/legacy-|owner-perm|fixture|company-one/);
 assert.deepEqual(scopes,[{companyId:target.companyId,credentialRef:target.credentialRef}]);
 assert.equal(requests.filter(x=>x.path==='/drive/v3/files/'+root.id).length,2);
 assert.equal(requests.filter(x=>x.path==='/drive/v3/files/'+file.id).length,1);
 assert.equal(requests.filter(x=>x.path==='/drive/v3/files/'+file.id+'/permissions').length,2);
 assert.ok(requests.every(x=>x.origin==='https://www.googleapis.com'&&x.method==='GET'&&x.redirect==='error'&&!x.q.has('alt')));
});
test('callback/root success alone does not pass missing or unapproved child, alias or other parent',async()=>{
 for(const setup of [
  {rootDetail:{isAppAuthorized:false}},{fileStatus:403},{fileStatus:404},{fileDetail:{isAppAuthorized:undefined}},
  {fileDetail:{trashed:true}},{fileDetail:{parents:['outside']}},{fileDetail:{parents:[root.id,'outside']}},
  {fileDetail:{id:'another-file'}},{fileDetail:{mimeType:'application/vnd.google-apps.shortcut'}},
  {fileDetail:{appProperties:{nextos_company_id:'outside-company'}}},
 ]){
  const {run}=fixture(setup);await assert.rejects(run(),{code:'DRIVE_LEGACY_FILE_REVIEW'});
 }
});
test('fails closed on inherited/public, group, unknown, later-page and incomplete ACL evidence',async()=>{
 for(const setup of [
  {rootEffective:[owner,{id:'external',type:'anyone',role:'reader',permissionDetails:[{inherited:true}]}]},
  {fileEffective:[owner,{id:'same-as-domain',type:'domain',role:'reader'}]},
  {fileEffective:[owner,{id:'group',type:'group',role:'reader'}]},
  {fileEffective:[owner,{id:'unreviewed',type:'user',role:'reader'}]},
  {filePage2:[{id:'late',type:'anyone',role:'reader'}]},
  {fileEffective:[]},{fileEffective:[owner,owner]},
 ]){
  const {run}=fixture(setup);await assert.rejects(run(),{code:'DRIVE_LEGACY_ACL_REVIEW'});
 }
});
test('rejects unknown rights and malformed reviewed IDs; account mismatch stops before touching files',async()=>{
 for(const capabilities of [{canShare:true},{canDownload:false,canShare:true},{canDownload:true}]){
  await assert.rejects(fixture({fileDetail:{capabilities}}).run(),{code:'DRIVE_LEGACY_CAPABILITY_REVIEW'});
 }
 for(const setup of [{representativeFileId:'https://example.invalid/'},{approvedUserPermissionIds:['invalid URL/']} ]){
  const {run,requests,scopes}=fixture(setup);
  await assert.rejects(run(),{code:'DRIVE_LEGACY_CONFIG'});assert.deepEqual(requests,[]);assert.deepEqual(scopes,[]);
 }
 const {run,requests}=fixture({account:'different'});
 await assert.rejects(run(),{code:'DRIVE_PREFLIGHT_ACCOUNT'});
 assert.equal(requests.length,1);assert.ok(requests[0].path.endsWith('/about'));
});
