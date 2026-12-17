import {randomBytes} from 'node:crypto';
import {hashPassword} from './session.mjs';
import {preflightSingleStaffStage,preflightProductionProjection,preflightPlatformPrincipalStage} from './native-staff-provisioning-preflight.mjs';

const validDatabase=/^nextos_migration_[a-z0-9_]{1,42}$/;
const conflict=()=>Error('STAFF_STAGE_CONFLICT');

// Operator-only helper; not a request handler. No runtime role receives the
// table privileges needed by this procedure. A runtime pool cannot run it.
export async function stageDisabledStaff({pool,expectedDatabase,source,productionReview,principalReview}={}){
 if(typeof pool?.connect!=='function'||typeof expectedDatabase!=='string'||!validDatabase.test(expectedDatabase))
  throw Error('STAFF_STAGE_DATABASE_NOT_APPROVED');
 if(principalReview!==undefined&&productionReview!==undefined)throw Error('STAFF_STAGE_AMBIGUOUS_REVIEW');
 const plan=principalReview!==undefined?preflightPlatformPrincipalStage({source,review:principalReview}):
  productionReview!==undefined?preflightProductionProjection({source,review:productionReview}):
  preflightSingleStaffStage(source);
 // The schema requires a scrypt value. There is no supplied, retained or
 // delivered password. A disabled row cannot authenticate, even with a hash.
 const unusableHash=await hashPassword(randomBytes(32).toString('hex'));
 const sql=await pool.connect();
 let transaction=false,discard=false;
 try{
  await sql.query('BEGIN');
  transaction=true;
  const db=await sql.query('SELECT current_database() AS name');
  if(db.rows?.length!==1||db.rows[0].name!==expectedDatabase)
   throw Error('STAFF_STAGE_DATABASE_NOT_APPROVED');
  const company=plan.sourceCompanyPolicy;
  const locked=await sql.query('SELECT payload FROM nextos_native.operational_company WHERE company_id=$1 FOR UPDATE',[company.id]);
  const target=locked.rows?.[0]?.payload;
  if(locked.rows?.length!==1||target?.id!==company.id||target.status!=='ativa'||target.arquivado!==false||
   target.plano!==company.plano||target.is_plataforma!==company.is_plataforma) throw conflict();

  // Unique constraints are also checked in the transaction; an earlier
  // inventory alone cannot rule out a concurrent or hidden conflict.
  const i=plan.identity,m=plan.membership,p=plan.destinationProfileAcl??plan.sourceProfileAcl;
  const identity=await sql.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES ($1,$2,$3,false) ON CONFLICT DO NOTHING RETURNING 1',
   [i.id,i.email,unusableHash]);
  if(identity.rowCount!==1)throw conflict();
  const membership=await sql.query('INSERT INTO nextos_auth.membership(identity_id,company_id,role,enabled) VALUES ($1,$2,$3,false) ON CONFLICT DO NOTHING RETURNING 1',
   [m.identity_id,m.company_id,m.role]);
  if(membership.rowCount!==1)throw conflict();
  const profile=await sql.query('INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload) VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING RETURNING 1',
   [m.company_id,m.identity_id,p.id,JSON.stringify(p)]);
  if(profile.rowCount!==1)throw conflict();
  await sql.query('COMMIT');
  transaction=false;
  // Only aggregate status. Do not leak private values into logs or stdout.
  return {status:'staged_disabled',identityRows:1,membershipRows:1,profileRows:1,invitationRows:0};
 }catch(error){
  if(transaction){try{await sql.query('ROLLBACK');}catch{discard=true;}}
  // pg may include e-mail/IDs in error.detail; never pass it to the caller.
  if(error?.message==='STAFF_STAGE_DATABASE_NOT_APPROVED'||error?.message==='STAFF_STAGE_CONFLICT')
   throw Error(error.message);
  throw Error('STAFF_STAGE_TRANSACTION_UNCONFIRMED');
 }finally{sql.release(discard);}
}
