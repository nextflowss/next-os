// Opt-in, operator-only evidence. Not wired to consent, readiness or workers.
import {checkDriveProvider} from './native-drive-provider-preflight.mjs';
import {isDriveCompanyRoot,validDriveId} from './native-drive-transport.mjs';

const fail=code=>Object.assign(new Error(code),{code});
const roles=new Set(['owner','organizer','fileOrganizer','writer','commenter','reader']);
const base='https://www.googleapis.com/drive/v3';

async function reviewedAcl(get,id,allowed,account){
 const ids=new Set(),pages=new Set();
 let page;
 for(let i=0;i<20;i++){
  const r=await get('/files/'+id+'/permissions',{
   supportsAllDrives:'true',pageSize:'100',
   fields:'nextPageToken,permissions(id,type,role,deleted,permissionDetails(inherited))',
   ...(page?{pageToken:page}:{}),
  });
  if(!Array.isArray(r.permissions)||r.permissions.length>100)throw fail('DRIVE_LEGACY_ACL_REVIEW');
  for(const p of r.permissions){
   if(p?.deleted===true)continue;
   if(p?.type!=='user'||!allowed.has(p.id)||!roles.has(p.role)||ids.has(p.id))throw fail('DRIVE_LEGACY_ACL_REVIEW');
   ids.add(p.id);
  }
  if(r.nextPageToken===undefined){
   if(!ids.has(account))throw fail('DRIVE_LEGACY_ACL_REVIEW');
   return;
  }
  page=r.nextPageToken;
  if(typeof page!=='string'||!page||page.length>2048||pages.has(page))throw fail('DRIVE_LEGACY_ACL_REVIEW');
  pages.add(page);
 }
 throw fail('DRIVE_LEGACY_ACL_REVIEW');
}
export async function checkDriveLegacyRepresentative({
 target,representativeFileId,approvedUserPermissionIds=[],getAccessToken,fetchImpl=globalThis.fetch,
}={}){
 if(!validDriveId(representativeFileId)||representativeFileId===target?.rootFolderId
  || !Array.isArray(approvedUserPermissionIds)||approvedUserPermissionIds.length>40
  || approvedUserPermissionIds.some(id=>!validDriveId(id))
  || typeof getAccessToken!=='function'||typeof fetchImpl!=='function')throw fail('DRIVE_LEGACY_CONFIG');
 let token;
 await checkDriveProvider({target,fetchImpl,getAccessToken:async scope=>{
  const credential=await getAccessToken(scope);
  token=credential?.accessToken;
  return credential;
 }});
 async function get(path,params){
  let r;
  try{
   r=await fetchImpl(base+path+'?'+new URLSearchParams(params),{
    method:'GET',headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000),
   });
  }catch{throw fail('DRIVE_LEGACY_PROVIDER');}
  if(r?.status===403||r?.status===404)throw fail('DRIVE_LEGACY_FILE_REVIEW');
  if(!r?.ok)throw fail('DRIVE_LEGACY_PROVIDER');
  try{
   const raw=await r.text();
   if(raw.length>256000)throw Error();
   const b=JSON.parse(raw);
   if(!b||typeof b!=='object'||Array.isArray(b))throw Error();
   return b;
  }catch{throw fail('DRIVE_LEGACY_PROVIDER');}
 }
 const read=id=>get('/files/'+id,{supportsAllDrives:'true',
  fields:'id,mimeType,parents,trashed,appProperties,isAppAuthorized,capabilities(canDownload,canShare)'});
 const {rootFolderId,companyId,expectedPermissionId}=target;
 const allowed=new Set([expectedPermissionId,...approvedUserPermissionIds]);
 const root=await read(rootFolderId);
 if(!isDriveCompanyRoot(root,rootFolderId,companyId)||root.isAppAuthorized!==true)throw fail('DRIVE_LEGACY_FILE_REVIEW');
 await reviewedAcl(get,rootFolderId,allowed,expectedPermissionId);
 const file=await read(representativeFileId);
 if(file.id!==representativeFileId||file.trashed!==false||file.isAppAuthorized!==true
  || !Array.isArray(file.parents)||file.parents.length!==1||file.parents[0]!==rootFolderId
  || typeof file.mimeType!=='string'||!file.mimeType||file.mimeType.startsWith('application/vnd.google-apps.')
  || (file.appProperties?.nextos_company_id!==undefined&&file.appProperties.nextos_company_id!==companyId))
  throw fail('DRIVE_LEGACY_FILE_REVIEW');
 if(file.capabilities?.canDownload!==true||typeof file.capabilities?.canShare!=='boolean')
  throw fail('DRIVE_LEGACY_CAPABILITY_REVIEW');
 await reviewedAcl(get,representativeFileId,allowed,expectedPermissionId);
 return {kind:'drive',status:'representative_metadata_checked',rootAppAuthorized:true,childAppAuthorized:true,
  childPrivateAclVerified:true,childDownloadCapability:true,childShareCapability:file.capabilities.canShare,
  bytesDownloaded:false,uploadVerified:false,activated:false};
}
