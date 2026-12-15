import {createDriveTransport,folderMime,validDriveId} from './native-drive-transport.mjs';
const fail=code=>Object.assign(new Error(code),{code});
const key=(v,n=120)=>typeof v==='string'&&v.length<=n&&/^[A-Za-z0-9_-]+$/.test(v);
const decimal=v=>typeof v==='string'&& /^\d{1,19}$/.test(v)&&BigInt(v)<=9223372036854775807n?BigInt(v):null;

export async function checkDriveProvider({target,getAccessToken,fetchImpl=globalThis.fetch}){
 const {companyId,credentialRef,expectedPermissionId,rootFolderId}=target??{};
 if(!target||Object.keys(target).length!==4||!key(companyId)||!key(credentialRef)||!key(expectedPermissionId,200)||!validDriveId(rootFolderId)||
  typeof getAccessToken!=='function'||typeof fetchImpl!=='function')throw fail('DRIVE_PREFLIGHT_CONFIG');
 let credential;
 try{credential=await getAccessToken({companyId,credentialRef});}catch{throw fail('DRIVE_PREFLIGHT_OAUTH');}
 if(credential?.companyId!==companyId||credential.credentialRef!==credentialRef||
  typeof credential.accessToken!=='string'||!credential.accessToken||credential.accessToken.length>10000||
  /[\r\n\0]/.test(credential.accessToken))throw fail('DRIVE_PREFLIGHT_OAUTH');
 const accessToken=credential.accessToken;
 let about;
 try{
  const query=new URLSearchParams({fields:'user(permissionId),storageQuota(limit,usage)'});
  const r=await fetchImpl('https://www.googleapis.com/drive/v3/about?'+query,{
   method:'GET',headers:{Authorization:'Bearer '+accessToken},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error();
  const raw=await r.text();if(raw.length>16384)throw Error();about=JSON.parse(raw);
 }catch{throw fail('DRIVE_PREFLIGHT_PROVIDER');}
 if(about?.user?.permissionId!==expectedPermissionId)throw fail('DRIVE_PREFLIGHT_ACCOUNT');
 const limit=decimal(about.storageQuota?.limit),usage=decimal(about.storageQuota?.usage);
 if(limit===null||usage===null||limit===0n)throw fail('DRIVE_PREFLIGHT_QUOTA_UNKNOWN');
 if(usage>=limit)throw fail('DRIVE_PREFLIGHT_QUOTA_FULL');
 try{
  const drive=createDriveTransport({accessToken,fetchImpl,beforeWrite:async()=>{throw fail('DRIVE_PREFLIGHT_READ_ONLY');}});
  const root=await drive.get(rootFolderId);
  if(!root||root.mimeType!==folderMime||root.trashed!==false||root.appProperties?.nextos_company_id!==companyId)
   throw fail('DRIVE_PREFLIGHT_ROOT');
  const acl=(await drive.permissions(rootFolderId)).filter(p=>p?.deleted!==true);
  const identity=acl.filter(p=>p?.type==='user'&&p.id===expectedPermissionId);
  if(acl.some(p=>['anyone','domain'].includes(p?.type))||identity.length!==1||
   !['owner','organizer','fileOrganizer','writer'].includes(identity[0].role))throw fail('DRIVE_PREFLIGHT_ROOT');
 }catch{throw fail('DRIVE_PREFLIGHT_ROOT');}
 return {kind:'drive',status:'provider_checked',identityVerified:true,quotaAvailable:true,rootVerified:true,
  uploadVerified:false,activated:false};
}
