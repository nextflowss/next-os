// Resolve only project-owned, dedicated delivery / raw video destinations.
// Never publish the root or 01_MATERIAIS. Legacy BRUTOS may contain raw
// images and other folders; only its known video children are released.
type Folder = { id: string; name: string; mimeType: string; parents?: string[]; trashed?: boolean; appProperties?: Record<string,string> };
type Dependencies = { getFolder: (id:string)=>Promise<Folder|null>; listChildren:(id:string)=>Promise<Folder[]>; ensureReader:(id:string)=>Promise<boolean> };
const FOLDER = "application/vnd.google-apps.folder";
const clean = (value:unknown)=>String(value??"").trim();
const normal = (value:unknown)=>clean(value).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const validId=(value:unknown)=>/^[A-Za-z0-9_-]+$/.test(clean(value));
function owned(folder:Folder|null, scope:any, parent?:string, name?:string) {
  if (!folder || folder.trashed || folder.mimeType!==FOLDER || !validId(folder.id)) return false;
  if (parent && (!Array.isArray(folder.parents)||folder.parents.length!==1||folder.parents[0]!==parent)) return false;
  if (name && normal(folder.name)!==normal(name)) return false;
  const props=folder.appProperties||{};
  return (!props.nextos_project_id || props.nextos_project_id===clean(scope.portal_project_id))
    && (!props.nextos_client_id || props.nextos_client_id===clean(scope.cliente_id));
}
export async function resolveProjectPortalFolders(scope:any, deps:Dependencies, includeRaw = true) {
  const result={deliverablesId:"",rawFolders:[] as {id:string;label:string}[]};
  if(scope?.portal_kind!=="project"||!validId(scope.driveFolderId)||!validId(scope.clientDriveFolderId))return result;
  const root=await deps.getFolder(scope.driveFolderId);
  if(!owned(root,scope,scope.clientDriveFolderId)||root!.id!==scope.driveFolderId)return result;
  // Explicit project folder IDs are server-side only and never taken from request.
  const final=validId(scope.driveEntregaveisFolderId)?await deps.getFolder(scope.driveEntregaveisFolderId):null;
  if(owned(final,scope,root!.id,"02_ENTREGAVEIS")&&final!.id===scope.driveEntregaveisFolderId&&await deps.ensureReader(final!.id))result.deliverablesId=final!.id;
  if(!includeRaw)return result;
  const materials=validId(scope.driveMateriaisFolderId)?await deps.getFolder(scope.driveMateriaisFolderId):null;
  if(!owned(materials,scope,root!.id,"01_MATERIAIS")||materials!.id!==scope.driveMateriaisFolderId)return result;
  const children=await deps.listChildren(materials!.id);
  const unique=(rows:Folder[],parent:string,name:string)=>{const matches=rows.filter(f=>owned(f,scope,parent,name));return matches.length===1?matches[0]:null};
  const release=async(folder:Folder|null,label:string)=>{
    if(!folder||result.rawFolders.some(item=>item.id===folder.id))return;
    // Fail closed on shortcuts, non-video documents, unexpected nested folders or foreign tags.
    // A dedicated empty folder is not displayed until there is a video to download.
    const contents=await deps.listChildren(folder.id);
    if(!contents.length||contents.some(f=>f.trashed||!f.mimeType?.startsWith("video/")||!Array.isArray(f.parents)||f.parents.length!==1||f.parents[0]!==folder.id||
      (f.appProperties?.nextos_project_id&&f.appProperties.nextos_project_id!==clean(scope.portal_project_id))||
      (f.appProperties?.nextos_client_id&&f.appProperties.nextos_client_id!==clean(scope.cliente_id))))return;
    if(await deps.ensureReader(folder.id))result.rawFolders.push({id:folder.id,label});
  };
  const modern=unique(children,materials!.id,"BRUTOS_VIDEOS");
  if(modern&&(!scope.driveBrutosVideosFolderId||scope.driveBrutosVideosFolderId===modern.id))await release(modern,"Takes brutos");
  const legacy=unique(children,materials!.id,"BRUTOS");
  if(legacy){
    const raw=await deps.listChildren(legacy.id);
    await release(unique(raw,legacy.id,"Videos 16x9"),"Takes brutos · 16:9");
    await release(unique(raw,legacy.id,"Videos 9x16"),"Takes brutos · 9:16");
  }
  return result;
}
