// Run against a disposable PostgreSQL 16 cluster with synthetic
// records only. The required specially named database must not exist yet.
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {exerciseGoogleStaffEnrollment} from './native-staff-enrollment-qa.mjs';

const socket=process.env.NEXTOS_STAGE_QA_SOCKET??'';
const ciFile=process.env.NEXTOS_QA_PASSWORD_FILE??'';
const ciFixture=process.env.GITHUB_ACTIONS==='true'&&ciFile!=='';
const port=Number(ciFixture?process.env.NEXTOS_QA_PORT:process.env.NEXTOS_STAGE_QA_PORT);
const user=ciFixture?'nextos_qa_owner':process.env.NEXTOS_STAGE_QA_USER??'';
if(!Number.isInteger(port)||port<1024||port>65535||
 (ciFixture?!!socket||!/^\/tmp\/nextos-staff-pg16-[A-Za-z0-9]{6}\/pgpass$/.test(ciFile):
  !!ciFile||!/^\/tmp\/nextos-staged-staff-pg16\.[A-Za-z0-9]+$/.test(socket)||!/^[a-z_][a-z_0-9]{0,30}$/.test(user)))
 throw Error('A fresh isolated PostgreSQL fixture is required');
const password=ciFixture?(await readFile(ciFile,'utf8')).trim():undefined;
if(ciFixture&&!/^[a-f0-9]{64}$/.test(password))throw Error('Invalid disposable database fixture');
const database='nextos_migration_staged_staff_qa';
const opts={host:ciFixture?'127.0.0.1':socket,port,user,password,ssl:false,connectionTimeoutMillis:3000,statement_timeout:5000};
const initial=new pg.Client({...opts,database:'postgres'});
await initial.connect();
try{
 assert.match((await initial.query('SELECT version()')).rows[0].version,/^PostgreSQL 16\./);
 if(ciFixture){
  const {rows}=await initial.query("SELECT datname FROM pg_database WHERE datistemplate=false ORDER BY datname");
  assert.deepEqual(rows.map(row=>row.datname),['nextos_staff_qa','postgres'],
   'CI cluster must be a fresh dedicated fixture');
 }
 await initial.query('CREATE DATABASE '+database);
}finally{await initial.end();}
const db=new pg.Pool({...opts,database,max:5});
const query=(...args)=>db.query(...args);
const schemas=['schema.sql','staff-federated-schema.sql','native-social-schema.sql','native-staff-enrollment-schema.sql',
 'native-staff-invitation-issuer-schema.sql','native-operational-schema.sql','native-staff-approval-store.sql',
 'native-staff-staged-enrollment.sql'];
const roles=new Set(['qa_google_enroll','qa_social_federation','qa_staged_issuer','qa_legacy_issuer','qa_approval_claim']);
const asRole=role=>({async query(sql,params){
 assert.ok(roles.has(role));
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  await c.query('SET LOCAL ROLE '+role);
  const result=await c.query(sql,params);
  await c.query('COMMIT');
  return result;
 }catch(e){await c.query('ROLLBACK');throw e;}
 finally{c.release();}
}});
const digest=()=>createHash('sha256').update(randomBytes(32)).digest('hex');
const provider='https://accounts.google.com';
const redeemSql='SELECT nextos_auth.redeem_google_staff_invitation($1,$2,$3,$4,$5) AS redeemed';
const issueSql='SELECT nextos_auth.issue_staged_google_staff_invitation($1,$2,$3,$4,$5) AS expiry';
const claimSql='SELECT nextos_staff_approval.claim_delivery($1,$2,$3,$4,$5,$6) AS claimed';
const approvalOnly=async id=>{
 const approvalRef=randomBytes(24).toString('base64url'), recipient=randomBytes(24).toString('base64url');
 const {rows:[a]}=await query(`INSERT INTO nextos_staff_approval.approval(approval_ref,identity_id,company_id,recipient_ref,expires_ms)
 VALUES($1,$2,'QA-A',$3,floor(extract(epoch FROM clock_timestamp())*1000)::bigint+180000) RETURNING expires_ms`,[approvalRef,id,recipient]);
 return {id,approvalRef,recipient,expiresMs:a.expires_ms,key:digest(),receipt:randomUUID()};
};
const seed=async (id,{role='operations',profile='producao',gate=true}={})=>{
 const mail=id+'@example.invalid';
 await query('INSERT INTO nextos_auth.identity(id,email) VALUES($1,$2)',[id,mail]);
 await query("INSERT INTO nextos_auth.membership(identity_id,company_id,role) VALUES($1,'QA-A',$2)",[id,role]);
 await query(`INSERT INTO nextos_native.operational_profile(company_id,identity_id,profile_id,payload) VALUES('QA-A',$1,$2,$3)`,
  [id,'p-'+id,{id:'p-'+id,user_id:id,empresa_id:'QA-A',papel:profile,status:'ativo',arquivado:false,email_normalizado:mail,
    modulos_habilitados:['roteiros'],categorias_responsabilidade:['producao']}]);
 const record=await approvalOnly(id);
 if(gate)await query(`INSERT INTO nextos_auth.google_staff_staging_gate
 (approval_ref,identity_id,company_id,profile_id,credential_version,reviewed_profile_sha256,reviewed_company_sha256,expires_at)
 SELECT $1,i.id,p.company_id,p.profile_id,i.credential_version,encode(sha256(convert_to(p.payload::text,'UTF8')),'hex'),
 encode(sha256(convert_to(c.payload::text,'UTF8')),'hex'),clock_timestamp()+interval '25 minutes'
 FROM nextos_auth.identity i JOIN nextos_native.operational_profile p ON p.identity_id=i.id
 JOIN nextos_native.operational_company c ON c.company_id=p.company_id WHERE i.id=$2`,[record.approvalRef,id]);
 return {...record,mail};
};
const issue=async ({id,key,receipt,approvalRef},company='QA-A')=>(await asRole('qa_staged_issuer')
 .query(issueSql,[id,company,key,receipt,approvalRef])).rows[0].expiry;
const claim=async ({id,approvalRef,recipient,expiresMs,receipt})=>(await asRole('qa_approval_claim')
 .query(claimSql,[approvalRef,id,'QA-A',recipient,expiresMs,receipt])).rows[0].claimed;
const redeem=async ({key,mail},subject,company='QA-A',issuer=provider)=>(await asRole('qa_google_enroll')
 .query(redeemSql,[key,company,issuer,subject,mail])).rows[0].redeemed;
const signin=async subject=>(await asRole('qa_social_federation').query(
 "SELECT nextos_auth.issue_social_session('google',$1,$2,$3,now()+interval '1 hour') AS ok",[provider,subject,digest()])).rows[0].ok;
const stageState=async id=>(await query(`SELECT i.enabled AS identity,m.enabled AS membership,
 (SELECT count(*)::int FROM nextos_auth.federated_identity f WHERE f.identity_id=i.id) AS bindings,
 (SELECT count(*)::int FROM nextos_auth.session s WHERE s.identity_id=i.id) AS sessions
 FROM nextos_auth.identity i JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id='QA-A' WHERE i.id=$1`,[id])).rows[0];
const off={identity:false,membership:false,bindings:0,sessions:0};
try{
 for(const f of schemas){
  if(f==='native-operational-schema.sql')await query('CREATE SCHEMA nextos_native; REVOKE ALL ON SCHEMA nextos_native FROM PUBLIC');
  await query(await readFile(new URL(f,import.meta.url),'utf8'));
 }
 await query(`
 CREATE ROLE qa_social_federation NOLOGIN;
 CREATE ROLE qa_staged_issuer NOLOGIN;
 CREATE ROLE qa_legacy_issuer NOLOGIN;
 CREATE ROLE qa_approval_claim NOLOGIN;
 GRANT USAGE ON SCHEMA nextos_auth TO qa_social_federation,qa_staged_issuer,qa_legacy_issuer;
 GRANT EXECUTE ON FUNCTION nextos_auth.issue_social_session(text,text,text,text,timestamptz) TO qa_social_federation;
 GRANT EXECUTE ON FUNCTION nextos_auth.issue_staged_google_staff_invitation(text,text,text,uuid,text) TO qa_staged_issuer;
 GRANT EXECUTE ON FUNCTION nextos_auth.issue_google_staff_invitation(text,text,text,uuid) TO qa_legacy_issuer;
 GRANT USAGE ON SCHEMA nextos_staff_approval TO qa_approval_claim;
 GRANT EXECUTE ON FUNCTION nextos_staff_approval.claim_delivery(text,text,text,text,bigint,uuid) TO qa_approval_claim;
 INSERT INTO nextos_native.operational_company(company_id,payload,read_ready)
 VALUES('QA-A','{"id":"QA-A","status":"ativa","arquivado":false}',true),
 ('QA-B','{"id":"QA-B","status":"ativa","arquivado":false}',true);`);
 await exerciseGoogleStaffEnrollment(query,asRole);

 const good=await seed('stage-good');
 await assert.rejects(asRole('qa_legacy_issuer').query(issueSql,[good.id,'QA-A',good.key,good.receipt,good.approvalRef]),e=>e.code==='42501');
 await assert.rejects(asRole('qa_google_enroll').query('SELECT * FROM nextos_auth.google_staff_staging_gate'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_staged_issuer').query('UPDATE nextos_auth.identity SET enabled=true'),e=>e.code==='42501');
 const noScope=await seed('stage-no-gate',{gate:false});
 assert.equal(await issue(noScope),null);
 const admin=await seed('stage-admin',{role:'admin',profile:'admin'});
 assert.equal(await issue(admin),null);
 assert.deepEqual(await stageState(admin.id),off);
 assert.equal(await issue(good,'QA-B'),null);
 assert.ok(await issue(good) instanceof Date);
 assert.equal(await issue(good),null);
 assert.equal(await signin('staged-good-oidc'),false);
 assert.equal(await redeem(good,'staged-good-oidc'),false);
 assert.deepEqual(await stageState(good.id),off);
 assert.equal(await claim(good),true);
 assert.equal(await redeem({...good,mail:'wrong@example.invalid'},'staged-good-oidc'),false);
 assert.equal(await redeem(good,'staged-good-oidc','QA-B'),false);
 assert.equal(await redeem(good,'staged-good-oidc','QA-A','https://example.invalid'),false);
 assert.equal(await redeem(good,'enrollment-sub'),false); // Existing Google subject in another tenant/identity.
 assert.deepEqual(await stageState(good.id),off);
 const outcomes=await Promise.all([redeem(good,'staged-good-oidc'),redeem(good,'staged-good-oidc')]);
 assert.deepEqual(outcomes.sort(),[false,true]);
 assert.deepEqual(await stageState(good.id),{identity:true,membership:true,bindings:1,sessions:0});
 assert.equal(await signin('staged-good-oidc'),true);
 assert.equal(await redeem(good,'other-subject'),false);
 assert.equal((await stageState(good.id)).sessions,1);

 for(const [id,mutation] of [
  ['stage-approval-revoked',"UPDATE nextos_staff_approval.approval SET revoked_at=clock_timestamp() WHERE identity_id=$1"],
  ['stage-gate-revoked',"UPDATE nextos_auth.google_staff_staging_gate SET revoked_at=clock_timestamp() WHERE identity_id=$1"],
  ['stage-role-changed',"UPDATE nextos_auth.membership SET role='finance' WHERE identity_id=$1"],
  ['stage-credential-rotated','UPDATE nextos_auth.identity SET credential_version=gen_random_uuid() WHERE id=$1'],
  ['stage-acl-changed',`UPDATE nextos_native.operational_profile
   SET payload=jsonb_set(payload,'{modulos_habilitados}','["financeiro"]') WHERE identity_id=$1`],
  ['stage-extra-company',"INSERT INTO nextos_auth.membership(identity_id,company_id,role) VALUES($1,'QA-B','operations')"],
 ]){
  const r=await seed(id);
  assert.ok(await issue(r) instanceof Date);
  assert.equal(await claim(r),true);
  await query(mutation,[id]);
  assert.equal(await redeem(r,id+'-oidc'),false);
  assert.deepEqual(await stageState(id),off);
 }
 // Roll back the binding if a deployment-specific membership trigger refuses
 // activation (for example, an exhausted company-seat limit).
 const rejected=await seed('stage-trigger-rejected');
 assert.ok(await issue(rejected) instanceof Date);
 assert.equal(await claim(rejected),true);
 await query(`CREATE FUNCTION nextos_auth.qa_reject_stage() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN IF NEW.identity_id='stage-trigger-rejected' AND NEW.enabled THEN RAISE EXCEPTION 'qa_refused'; END IF; RETURN NEW; END; $$;
 CREATE TRIGGER qa_reject_stage BEFORE UPDATE ON nextos_auth.membership
 FOR EACH ROW EXECUTE FUNCTION nextos_auth.qa_reject_stage();`);
 await assert.rejects(redeem(rejected,'trigger-rejected-sub'),/qa_refused/);
 assert.deepEqual(await stageState(rejected.id),off);
 assert.equal((await query('SELECT consumed_at FROM nextos_auth.google_staff_invitation WHERE token_hash=$1',[rejected.key])).rows[0].consumed_at,null);
 process.stdout.write('NEXTOS_STAGED_STAFF_PG16_OK\n');
}finally{await db.end();}
