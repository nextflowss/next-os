import {preflightPlatformStaffHold} from './native-staff-provisioning-preflight.mjs';

// Dedicated private operator function. The hold table is not referenced by
// authenticators, permission resolvers, grant issuance or account creation.
export async function stagePlatformStaffHold({pool,expectedDatabase,source,review}={}){
 if(typeof pool?.connect!=='function'||typeof expectedDatabase!=='string'||
    !/^nextos_migration_[a-z0-9_]{1,42}$/.test(expectedDatabase))
  throw Error('PLATFORM_HOLD_DATABASE_NOT_APPROVED');
 const plan=preflightPlatformStaffHold({source,review});
 const sql=await pool.connect();
 let active=false,discard=false;
 try{
  await sql.query('BEGIN');active=true;
  const db=await sql.query('SELECT current_database() AS name');
  if(db.rows?.length!==1||db.rows[0].name!==expectedDatabase)throw Error('PLATFORM_HOLD_DATABASE_NOT_APPROVED');
  const companyId=plan.companyPolicy.id;
  const company=await sql.query('SELECT payload FROM nextos_native.operational_company WHERE company_id=$1 FOR UPDATE',[companyId]);
  const p=company.rows?.[0]?.payload;
  if(company.rows?.length!==1||p?.id!==companyId||p.status!=='ativa'||p.arquivado!==false||
    p.is_plataforma!==true||p.plano!==plan.companyPolicy.plano)throw Error('PLATFORM_HOLD_CONFLICT');
  const existing=await sql.query('SELECT count(*)::int AS n FROM nextos_auth.identity WHERE id=$1',[plan.identityId]);
  if(existing.rows?.length!==1||existing.rows[0].n!==0)throw Error('PLATFORM_HOLD_CONFLICT');
  const out=await sql.query(
   'INSERT INTO nextos_migration_review.platform_staff_hold(company_id,identity_id,profile_id,source_profile_role,source_native_role,platform_authority,modules,categories,review_ref) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9) ON CONFLICT DO NOTHING RETURNING 1',
    [companyId,plan.identityId,plan.profileId,plan.sourceProfileRole,plan.sourceNativeRole,
     plan.platformAuthority,JSON.stringify(plan.modules),JSON.stringify(plan.categories),plan.reviewRef]);
  if(out.rowCount!==1)throw Error('PLATFORM_HOLD_CONFLICT');
  await sql.query('COMMIT');active=false;
  return {status:'held_only',holdRows:1,identityRows:0,grants:0,invites:0};
 }catch(e){
  if(active){try{await sql.query('ROLLBACK');}catch{discard=true;}}
  if(e?.message==='PLATFORM_HOLD_DATABASE_NOT_APPROVED'||e?.message==='PLATFORM_HOLD_CONFLICT')
   throw Error(e.message);
  throw Error('PLATFORM_HOLD_TRANSACTION_UNCONFIRMED');
 }finally{sql.release(discard);}
}
