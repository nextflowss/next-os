// Build-time native substitute for the original SDK facade. Unsupported calls fail closed.
const denied=()=>Object.assign(new Error('Operação ainda não integrada ao Next OS independente.'),{status:503,code:'NATIVE_OPERATION_NOT_READY'});
const unavailable=()=>Promise.reject(denied());
const validObject=v=>v&&typeof v==='object'&&!Array.isArray(v);
const api='/api/v1/native/authorized-data';
const operations=new Set(['update_three_stage_check','three_stage_capability','initialize_three_stage_cycle','list_resources','list_related_records','get_record','get_crm_duplicate_marker','set_crm_duplicate_marker','list_financial_settlements','list_time_entries','get_company_branding','get_proposal_company_identity','settle_financial','reverse_financial','settle_financial_batch','generate_contract_financial','create_recurring_tasks','preview_cycle_progress','review_cycle_reconciliation','save_cycle_reconciliation','get_project_piece_metadata','update_project_piece_metadata','get_catalog_draft_metadata','update_catalog_draft_metadata','command']);
export function createNativeClient({transport=globalThis.fetch?.bind(globalThis),navigate=path=>globalThis.window?.location.replace(path)}={}){
 let loginRequested=false;
 function requireLogin(){
  if(!loginRequested){loginRequested=true;navigate('/entrar');}
 }
 async function post(path,payload,{multipartCompany,signal}={}){
  if(typeof transport!=='function')throw denied();
  const r=await transport(path,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',...(signal?{signal}:{}),...(multipartCompany?{headers:{'X-NextOS-Company':multipartCompany},body:payload}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})});
  let value;try{value=await r.json();}catch{throw Object.assign(new Error('Resposta inválida do servidor independente.'),{status:503,code:'INVALID_DATA_RESPONSE'});}
  if(path===api&&r.status===401&&(value?.code??value?.error)==='UNAUTHENTICATED')requireLogin();
  if(!r.ok)throw Object.assign(new Error(typeof value?.error==='string'?value.error:'Solicitação recusada.'),{status:r.status,code:typeof value?.code==='string'?value.code:'NATIVE_REQUEST_FAILED'});
  if(!validObject(value)||value.error)throw denied();
  return value;
 }
 const unsupported=new Proxy(Object.create(null),{get:(_t,key)=>key==='then'?undefined:unavailable});
 const namespace=new Proxy(Object.create(null),{get:(_t,key)=>key==='then'?undefined:unsupported});
 const auth={
  async me(){const r=await post(api,{operation:'native_session'});if(!r.user?.id)throw denied();return r.user;},
  async isAuthenticated(){try{await auth.me();return true;}catch(e){if(e.status===401)return false;throw e;}},
  redirectToLogin:requireLogin,
  async logout(){
   const r=await post('/pilot/staff/logout',{},{signal:AbortSignal.timeout?.(15000)});
   if(r.authenticated!==false)throw denied();
   navigate('/entrar');
  }
 };
 return {auth,entities:namespace,integrations:namespace,appLogs:unsupported,users:unsupported,agents:unsupported,
  functions:{
   async invoke(name,payload={}){
    if(!validObject(payload))throw denied();
    if(name==='transcribeAudio'){
     if(typeof payload.empresaId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(payload.empresaId)||
       !(payload.audio instanceof File)||payload.audio.size===0||payload.audio.size>12*1024*1024||
       Object.keys(payload).some(k=>!['empresaId','audio'].includes(k)))throw denied();
     const form=new FormData();
     form.set('empresaId',payload.empresaId);
     form.set('audio',payload.audio,'audio');
     return {data:await post(api,form,{multipartCompany:payload.empresaId})};
    }
    if(name==='manageContractDocument'&&payload.operation==='list_versions'&&Object.keys(payload).every(k=>['operation','empresaId','contractId'].includes(k)))
     return {data:await post(api,{operation:'list_contract_version_metadata',empresaId:payload.empresaId,contractId:payload.contractId})};
    if(name==='manageNextOSAccess'){
     if(payload.operation==='list_my_workspaces')return {data:await post(api,{operation:'native_workspaces'})};
     if(payload.operation==='resolve_current_access')return {data:await post(api,{operation:'resolve_current_access',empresaId:payload.empresaId})};
     if(payload.operation==='list_access_profiles')return {data:await post(api,{operation:'list_access_profiles',empresaId:payload.empresaId})};
     if(payload.operation==='set_access_display_name')return {data:await post(api,payload)};
    if(payload.operation==='list_responsible_directory')return {data:await post(api,{operation:'list_responsible_directory',empresaId:payload.empresaId,resource:payload.resource})};
     throw denied();
    }
    if(name==='manageWebPush'&&['config','subscribe','unsubscribe'].includes(payload.operation)){
     const {operation,...rest}=payload;
     return {data:await post(api,{...rest,operation:'native_push',pushOperation:operation})};
    }
    if(name!=='nextosAuthorizedData'||!operations.has(payload.operation))throw denied();
    const intent=payload.operation==='command'&&['Cliente','Contrato','Projeto','Tarefa','Agenda'].includes(payload.resource)&&!payload.commandId&&['create','update','archive','restore'].includes(payload.action)
     ?{...payload,commandId:globalThis.crypto.randomUUID()}:payload;
    return {data:await post(api,intent)};
   },
   fetch:unavailable
  }
 };
}
export const base44=createNativeClient();
