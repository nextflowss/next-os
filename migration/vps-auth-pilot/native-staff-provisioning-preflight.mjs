import {
 NEXTOS_MODULES, RESPONSIBILITY_CATEGORIES, PLAN_MAX_MODULES, normalizeEmail, getEffectiveModules,
} from '../../base44/shared/nextos-access.ts';
import {previewStaffMembership} from './staff-membership-preview.mjs';

// Offline only. Callers must obtain both snapshots and the complete target
// identity inventory through the reviewed private procedure. No DB or OAuth I/O.
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(value);
const plain=value=>value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;
const fail=code=>{throw Error(code);};
const allowedRoles=new Set(['producao','comercial','financeiro']);
const archived=value=>value===false||value==='false'?false:value===true||value==='true'?true:null;
const sortedList=(value,allowed)=>{
 let list=value;
 if(typeof value==='string'){try{list=JSON.parse(value);}catch{fail('invalid_acl');}}
 if(!Array.isArray(list)||list.some(x=>typeof x!=='string'||!allowed.includes(x))||
    new Set(list).size!==list.length)fail('invalid_acl');
 return [...list].sort();
};
const scopedEmail=value=>{
 const email=normalizeEmail(value);
 if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('invalid_source_email');
 return email;
};
function select(snapshot,reviewedProfileCount,{companyId,userId,profileId},mode) {
 if(!plain(snapshot)||!Number.isInteger(reviewedProfileCount)||reviewedProfileCount<1||reviewedProfileCount>500)
  fail('invalid_snapshot');
 let candidates;
 try{({candidates}=previewStaffMembership({companies:snapshot.companies,users:snapshot.users,
  accessProfiles:snapshot.accessProfiles,expectedProfileCount:reviewedProfileCount,includeClients:true}));}
 catch{fail('invalid_snapshot');}
 const candidate=candidates.find(c=>c.companyId===companyId&&c.sourceUserId===userId);
 const profile=snapshot.accessProfiles.find(p=>p.id===profileId);
 if(!candidate||!profile||profile.user_id!==userId||profile.empresa_id!==companyId||
    profile.status!=='ativo'||archived(profile.arquivado)!==false) fail('not_eligible_by_source_id');
 if(!allowedRoles.has(profile.papel)&&!(mode!=='first'&&profile.papel==='admin'))fail('administrative_profile_not_supported');
 const user=snapshot.users.find(u=>u.id===userId);
 if(user.role!=='user'&&!(mode==='platform_hold'&&user.role==='admin'))fail('administrative_identity_not_supported');
 if(candidates.filter(c=>c.sourceUserId===userId).length!==1)fail('multi_company_identity_not_supported');
 const company=snapshot.companies.find(c=>c.id===companyId);
 const email=scopedEmail(user.email);
 if(scopedEmail(profile.email_normalizado)!==email)fail('identity_mismatch');
 if(snapshot.users.some(u=>u.id!==userId&&normalizeEmail(u.email)===email))fail('source_email_collision');
 if(!Object.hasOwn(PLAN_MAX_MODULES,company.plano)||archived(company.is_plataforma)===null)
  fail('invalid_company_policy');
 // The legacy platform policy exposes platform-only modules for its admins.
 const platform=archived(company.is_plataforma);
 if(mode==='platform_hold'||mode==='production_projection'){
  if(profile.papel!=='admin'||platform!==true)fail('not_platform_administrator');
 }else if(profile.papel==='admin'&&platform!==false)fail('platform_admin_not_supported');
 return {
  email,
  company:{id:companyId,plano:company.plano,is_plataforma:archived(company.is_plataforma)},
  profile:{id:profileId,empresa_id:companyId,user_id:userId,email_normalizado:email,status:'ativo',arquivado:false,
   papel:profile.papel,modulos_habilitados:sortedList(profile.modulos_habilitados,NEXTOS_MODULES),
   categorias_responsabilidade:sortedList(profile.categorias_responsabilidade,RESPONSIBILITY_CATEGORIES)},
  sourceNativeRole:user.role,
  membershipRole:candidate.role,projectsRead:candidate.projectsRead,clientsRead:candidate.clientsRead,
 };
}

/** Private in-memory result. Never write to logs or treat as an activation grant. */
function preflight({historical,current,expectedCounts,selection,targetIdentities}={},mode='first') {
 if(!plain(selection)||Object.keys(selection).length!==3||
  !['companyId','userId','profileId'].every(k=>Object.hasOwn(selection,k)&&id(selection[k]))) fail('invalid_selection');
 if(!plain(expectedCounts)||!Array.isArray(targetIdentities)||targetIdentities.length>10000)fail('invalid_inventory');
 const prior=select(historical,expectedCounts.historical,selection,mode);
 const fresh=select(current,expectedCounts.current,selection,mode);
 if(JSON.stringify(prior)!==JSON.stringify(fresh))fail('source_acl_changed');
 const seenIds=new Set(),seenEmails=new Set();
 for(const row of targetIdentities) {
  if(!plain(row)||!id(row.id))fail('invalid_inventory');
  const email=scopedEmail(row.email);
  if(seenIds.has(row.id)||seenEmails.has(email))fail('invalid_inventory');
  seenIds.add(row.id);seenEmails.add(email);
  // Collisions block; they never authorize reuse, linking or updating.
  if(row.id===selection.userId||email===fresh.email)fail('target_identity_exists');
 }
 if(mode==='platform_hold'||mode==='production_projection'){
  return {company:fresh.company,profile:fresh.profile,
   sourceNativeRole:fresh.sourceNativeRole,platformAuthority:fresh.sourceNativeRole==='admin'
    ?'platform_principal':'platform_company_admin'};
 }
 return {
  identity:{id:selection.userId,email:fresh.email,enabled:false},
  membership:{identity_id:selection.userId,company_id:selection.companyId,role:fresh.membershipRole,enabled:false},
  sourceCompanyPolicy:fresh.company,
  sourceProfileAcl:fresh.profile,
  candidateReadGrants:{projects:fresh.projectsRead,clients:fresh.clientsRead},
  status:'disabled_candidate_only',
 };
}

export function preflightSingleStaff(input){return preflight(input);}
export function preflightSingleStaffStage(input){return preflight(input,'stage');}

/** Hold evidence only; caller supplies separately reviewed private authority decision. */
export function preflightPlatformStaffHold({source,review}={}){
 if(!plain(review)||!id(review.reviewRef)||!['platform_principal','platform_company_admin'].includes(review.expectedAuthority))
  fail('platform_authority_review_required');
 const plan=preflight(source,'platform_hold');
 if(review.expectedAuthority!==plan.platformAuthority)fail('platform_authority_mismatch');
 const {id:profileId,user_id:identityId,modulos_habilitados,categorias_responsabilidade}=plan.profile;
 return {reviewRef:review.reviewRef,companyPolicy:plan.company,profileId,identityId,
  sourceProfileRole:'admin',sourceNativeRole:plan.sourceNativeRole,platformAuthority:plan.platformAuthority,
  modules:[...modulos_habilitados],categories:[...categorias_responsabilidade],status:'held_no_auth'};
}

/** Prepare a reviewed, non-principal admin's lower-privilege destination; never returns an activation grant. */
export function preflightProductionProjection({source,review}={}){
 const scope=source?.selection;
 if(!plain(review)||Object.keys(review).length!==5||!id(review.reviewRef)||
    review.companyId!==scope?.companyId||review.userId!==scope?.userId||review.profileId!==scope?.profileId||
    review.destinationRole!=='producao')fail('production_scope_review_required');
 const plan=preflight(source,'production_projection');
 if(plan.platformAuthority!=='platform_company_admin'||plan.sourceNativeRole!=='user')
  fail('platform_principal_not_projectable');
 const profile={...plan.profile,papel:'producao'};
 const allowed=new Set(getEffectiveModules({...profile,empresa_plano:plan.company.plano,
  empresa_is_plataforma:plan.company.is_plataforma}));
 profile.modulos_habilitados=profile.modulos_habilitados.filter(module=>allowed.has(module));
 return {
  identity:{id:scope.userId,email:plan.profile.email_normalizado,enabled:false},
  membership:{identity_id:scope.userId,company_id:scope.companyId,role:'operations',enabled:false},
  sourceCompanyPolicy:plan.company,sourceProfileAcl:plan.profile,destinationProfileAcl:profile,
  candidateReadGrants:{projects:false,clients:false},reviewRef:review.reviewRef,status:'disabled_candidate_only',
 };
}


/** Private operator-only staging. Does not issue or authorize a principal grant. */
export function preflightPlatformPrincipalStage({source,review}={}){
 const scope=source?.selection;
 if(!plain(review)||Object.keys(review).length!==5||!id(review.reviewRef)||
    review.companyId!==scope?.companyId||review.userId!==scope?.userId||review.profileId!==scope?.profileId||
    review.expectedAuthority!=='platform_principal')fail('principal_stage_review_required');
 const plan=preflight(source,'platform_hold');
 if(plan.platformAuthority!=='platform_principal'||plan.sourceNativeRole!=='admin')
  fail('principal_stage_source_is_not_principal');
 return {
  identity:{id:scope.userId,email:plan.profile.email_normalizado,enabled:false},
  membership:{identity_id:scope.userId,company_id:scope.companyId,role:'admin',enabled:false},
  sourceCompanyPolicy:plan.company,sourceProfileAcl:plan.profile,
  candidateReadGrants:{projects:false,clients:false},reviewRef:review.reviewRef,status:'disabled_candidate_only',
 };
}
