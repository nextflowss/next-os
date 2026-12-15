import {getEffectiveModules, normalizeEmail, NEXTOS_MODULES, PLAN_MAX_MODULES} from '../../base44/shared/nextos-access.ts';

// Offline reconciliation only. No credential, activation, user creation, or permission writes.
// Use the existing role/plan policy, rather than treating a Base44 account admin as tenant admin.
const roles = Object.freeze({admin:'admin',producao:'operations',comercial:'commercial',financeiro:'finance'});
const statuses = new Set(['ativo','suspenso','convidado','revogado']);
const moduleNames = new Set(NEXTOS_MODULES);
const id = x => typeof x==='string' && /^[A-Za-z0-9_-]{1,120}$/.test(x);
const booleanFlag = x => x===true || x==='true' ? true : x===false || x==='false' ? false : null;
const key = (a,b) => a+'|'+b;
function index(rows){
 const out=new Map();
 if(!Array.isArray(rows)) throw Error('invalid_snapshot');
 for(const r of rows){
  if(!id(r?.id)||out.has(r.id))throw Error('invalid_snapshot_id');
  out.set(r.id,r);
 }
 return out;
}
function modules(value){
 let parsed=value;
 if(typeof parsed==='string'){try{parsed=JSON.parse(parsed);}catch{return null;}}
 return Array.isArray(parsed)&&parsed.every(x=>typeof x==='string'&&moduleNames.has(x)) ? parsed : null;
}

export function previewStaffMembership({companies,users,accessProfiles,expectedProfileCount,includeClients=false}){
 const orgs=index(companies),people=index(users),profiles=index(accessProfiles);
 if(!Number.isInteger(expectedProfileCount)||profiles.size!==expectedProfileCount)throw Error('profile_count_mismatch');
 const duplicatesById=new Map(),duplicatesByEmail=new Map(), stats={eligible:0,projects:0,excluded:0,blocked:0,reasons:{}};
 const deny=(reason,excluded=false)=>{
  stats[excluded?'excluded':'blocked']++;
  stats.reasons[reason]=(stats.reasons[reason]??0)+1;
 };
 for(const r of profiles.values()){
  // A missing archive flag is ambiguous, not safe to discard from duplicate detection.
  if (r.status==='revogado'||booleanFlag(r.arquivado)===true)continue;
  for(const [map,value] of [[duplicatesById,r.user_id],[duplicatesByEmail,normalizeEmail(r.email_normalizado)]]){
   if(!value)continue;
   const ref=key(r.empresa_id,value);
   map.set(ref,(map.get(ref)??0)+1);
  }
 }
 const candidates=[];
 if(includeClients)stats.clients=0;
 for(const r of profiles.values()){
  if(!statuses.has(r.status)||booleanFlag(r.arquivado)===null){deny('ambiguous_profile');continue;}
  if(r.status!=='ativo'||booleanFlag(r.arquivado)){deny('inactive_profile',true);continue;}
  const company=orgs.get(r.empresa_id), user=people.get(r.user_id);
  if(!company||company.status!=='ativa'||booleanFlag(company.arquivado)!==false){deny('inactive_company');continue;}
  const email=normalizeEmail(r.email_normalizado);
  if(!user||!email||normalizeEmail(user.email)!==email){deny('unverified_identity');continue;}
  if((duplicatesById.get(key(company.id,user.id))??0)!==1||(duplicatesByEmail.get(key(company.id,email))??0)!==1){
   deny('ambiguous_membership');continue;
  }
  const companyPlan=String(company.plano??'').trim().toLowerCase();
  const mappedModules=modules(r.modulos_habilitados);
  if(!Object.hasOwn(roles,r.papel)||!Object.hasOwn(PLAN_MAX_MODULES,companyPlan)||!mappedModules){
   deny('unverified_policy');continue;
  }
  const effectiveModules=getEffectiveModules({papel:r.papel,status:'ativo',modulos_habilitados:mappedModules,
   empresa_plano:companyPlan,empresa_is_plataforma:booleanFlag(company.is_plataforma)===true});
  // Scope the first UI to the Projetos module, not the broader resource-read permissions.
  const projectsRead=effectiveModules.includes('projetos');
  stats.eligible++;if(projectsRead)stats.projects++;
  const clientsRead=effectiveModules.includes('clientes');
  if(includeClients&&clientsRead)stats.clients++;
  candidates.push({sourceUserId:user.id,companyId:company.id,role:roles[r.papel],projectsRead,enabled:false,...(includeClients?{clientsRead}:{})});
 }
 return {candidates,stats};
}
