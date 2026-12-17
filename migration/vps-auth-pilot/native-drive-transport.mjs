// Narrow Google Drive v3 transport. It never accepts an arbitrary URL,
 // deletes/moves files or grants public write access. Token supplied server-side.
const api='https://www.googleapis.com/drive/v3';
export const folderMime='application/vnd.google-apps.folder';
export const isDriveCompanyRoot=(folder,rootFolderId,companyId)=>
 folder!=null&&folder.id===rootFolderId&&folder.trashed===false&&folder.mimeType===folderMime&&
 folder.appProperties?.nextos_company_id===companyId;
export const validDriveId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
export const review=()=>Object.assign(Error('DRIVE_REVIEW_REQUIRED'),{code:'DRIVE_REVIEW_REQUIRED'});
const unavailable=()=>Object.assign(Error('DRIVE_PROVIDER_UNAVAILABLE'),{code:'DRIVE_PROVIDER_UNAVAILABLE'});
const id=v=>{if(!validDriveId(v))throw review();return encodeURIComponent(v);};
const esc=v=>String(v).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
const fields='id,name,mimeType,trashed,parents,appProperties';
export function createDriveTransport({accessToken,fetchImpl=globalThis.fetch,beforeWrite}){
 if(typeof accessToken!=='string'||!accessToken||accessToken.length>10000||/[\r\n]/.test(accessToken)||typeof fetchImpl!=='function'||typeof beforeWrite!=='function')throw unavailable();
 async function request(method,path,params={},body,accepted=[]){
  if(method!=='GET')await beforeWrite();
  let response;
  try{
   response=await fetchImpl(api+path+'?'+new URLSearchParams(params),{method,headers:{Authorization:'Bearer '+accessToken,...(body?{'Content-Type':'application/json'}:{})},redirect:'error',signal:AbortSignal.timeout(15000),...(body?{body:JSON.stringify(body)}:{})});
  }catch{throw unavailable();}
  if(accepted.includes(response.status))return {status:response.status};
  if(!response.ok){if([400,401,403,404].includes(response.status))throw review();throw unavailable();}
  let data;try{const text=await response.text();if(text.length>2000000)throw Error();data=JSON.parse(text);}catch{throw unavailable();}
  if(!data||typeof data!=='object')throw unavailable();
  return data;
 }
 async function get(folderId){
  const r=await request('GET','/files/'+id(folderId),{fields,supportsAllDrives:'true'},undefined,[404]);
  if(r.status===404)return null;
  if(r.id!==folderId)throw review();return r;
 }
 async function collect(path,params,key){
  const all=[],seen=new Set();let page;
  for(let i=0;i<20;i++){
   const r=await request('GET',path,{...params,...(page?{pageToken:page}:{})});
   if(r.incompleteSearch===true||!Array.isArray(r[key]))throw review();
   all.push(...r[key]);if(all.length>2000)throw review();
   if(!r.nextPageToken)return all;
   if(typeof r.nextPageToken!=='string'||seen.has(r.nextPageToken))throw review();
   page=r.nextPageToken;seen.add(page);
  }
  throw review();
 }
 async function children(parent,selector=''){
  id(parent);
  return collect('/files',{q:"'"+esc(parent)+"' in parents and trashed = false"+selector,fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:'100',spaces:'drive',supportsAllDrives:'true',includeItemsFromAllDrives:'true'},'files');
 }
 async function find(parent,spec){
  const role=esc(spec.appProperties.nextos_folder_role);
  return children(parent," and (name = '"+esc(spec.name)+"' or appProperties has { key='nextos_folder_role' and value='"+role+"' })");
 }
 async function allocate(){
  const r=await request('GET','/files/generateIds',{count:'1',space:'drive',type:'files'});
  if(!Array.isArray(r.ids)||r.ids.length!==1||!validDriveId(r.ids[0]))throw unavailable();
  return r.ids[0];
 }
 async function create(folderId,parent,spec){
  id(folderId);id(parent);
  await request('POST','/files',{fields,supportsAllDrives:'true'},{id:folderId,name:spec.name,mimeType:folderMime,parents:[parent],appProperties:spec.appProperties},[409]);
  const result=await get(folderId);if(!result)throw unavailable();return result;
 }
 async function permissions(folderId){
  return collect('/files/'+id(folderId)+'/permissions',{fields:'nextPageToken,permissions(id,type,role,emailAddress,allowFileDiscovery,deleted)',pageSize:'100',supportsAllDrives:'true'},'permissions');
 }
 async function ensureTeam(folderId,emails){
  for(const email of emails){
   const matches=(await permissions(folderId)).filter(p=>p.deleted!==true&&p.type==='user'&&String(p.emailAddress||'').toLowerCase()===email);
   if(matches.length>1)throw review();
   const existing=matches[0],allowed=['owner','organizer','fileOrganizer','writer'];
   if(existing&&allowed.includes(existing.role))continue;
   if(existing)throw review(); // do not silently elevate a legacy reader
   await request('POST','/files/'+id(folderId)+'/permissions',{supportsAllDrives:'true',sendNotificationEmail:'false',fields:'id,type,role,emailAddress'},{type:'user',role:'writer',emailAddress:email});
   if(!(await permissions(folderId)).some(p=>p.deleted!==true&&p.type==='user'&&String(p.emailAddress||'').toLowerCase()===email&&allowed.includes(p.role)))throw unavailable();
  }
 }
 async function privateFolder(folderId){
  if((await permissions(folderId)).some(p=>p.deleted!==true&&['anyone','domain'].includes(p.type)))throw review();
 }
 async function publicReader(folderId){
  const list=await permissions(folderId);
  if(list.some(p=>p.deleted!==true&&p.type==='domain'))throw review();
  const publicEntries=list.filter(p=>p.deleted!==true&&p.type==='anyone');
  if(publicEntries.length===1&&publicEntries[0].role==='reader'&&publicEntries[0].allowFileDiscovery===false)return;
  if(publicEntries.length|| (await children(folderId)).length)throw review(); // never expose a populated legacy folder
  await request('POST','/files/'+id(folderId)+'/permissions',{supportsAllDrives:'true',fields:'id,type,role,allowFileDiscovery'},{type:'anyone',role:'reader',allowFileDiscovery:false});
  const checked=(await permissions(folderId)).filter(p=>p.deleted!==true&&p.type==='anyone');
  if(checked.length!==1||checked[0].role!=='reader'||checked[0].allowFileDiscovery!==false)throw unavailable();
 }
 return {get,find,allocate,create,ensureTeam,privateFolder,publicReader,children,permissions};
}
