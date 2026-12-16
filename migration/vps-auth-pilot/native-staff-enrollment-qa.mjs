import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';

export async function exerciseGoogleStaffEnrollment(q, asRole) {
 const base=['enroll-a','enroll-b','enroll-revoked'];
 const args=base.map(x=>x+'@example.invalid');
 const issuer='https://accounts.google.com';
 const hash=()=>createHash('sha256').update(randomBytes(32)).digest('hex');
 await q(`CREATE ROLE qa_google_enroll NOLOGIN;
  GRANT USAGE ON SCHEMA nextos_auth TO qa_google_enroll;
  GRANT EXECUTE ON FUNCTION nextos_auth.redeem_google_staff_invitation(text,text,text,text,text) TO qa_google_enroll;`);
 for(let i=0;i<base.length;i++){
  await q('INSERT INTO nextos_auth.identity(id,email,enabled) VALUES($1,$2,true)',[base[i],args[i]]);
  await q("INSERT INTO nextos_auth.membership VALUES($1,$2,'operations',true)",[base[i],i===1?'ENROLL-B':'ENROLL-A']);
 }
 const mint=async(id,company,expired=false)=>{
  const key=hash();
  await q(`INSERT INTO nextos_auth.google_staff_invitation(token_hash,identity_id,company_id,credential_version,issued_at,expires_at)
   SELECT $1,id,$2,credential_version,now()-interval '1 hour',CASE WHEN $4 THEN now()-interval '1 minute' ELSE now()+interval '15 minutes' END
    FROM nextos_auth.identity WHERE id=$3`,[key,company,id,expired]);
  return key;
 };
 const redeemSql='SELECT nextos_auth.redeem_google_staff_invitation($1,$2,$3,$4,$5) AS redeemed';
 const redeem=async(...values)=>(await asRole('qa_google_enroll').query(redeemSql,values)).rows[0].redeemed;
 const signin=async(subject)=>(await asRole('qa_social_federation').query(
  "SELECT nextos_auth.issue_social_session('google',$1,$2,$3,now()+interval '1 hour') AS authenticated",[issuer,subject,hash()])).rows[0].authenticated;
 const token=await mint(base[0],'ENROLL-A'), duplicate=await mint(base[0],'ENROLL-A'), other=await mint(base[1],'ENROLL-B');
 const revoked=await mint(base[2],'ENROLL-A'), expired=await mint(base[2],'ENROLL-A',true);
 await assert.rejects(asRole('qa_social_federation').query(redeemSql,[token,'ENROLL-A',issuer,'enrollment-sub',args[0]]),e=>e.code==='42501');
 await assert.rejects(asRole('qa_google_enroll').query('SELECT token_hash FROM nextos_auth.google_staff_invitation'),e=>e.code==='42501');
 assert.equal(await signin('enrollment-sub'),false);
 assert.equal(await redeem(token,'ENROLL-B',issuer,'enrollment-sub',args[0]),false);
 assert.equal(await redeem(token,'ENROLL-A',issuer,'enrollment-sub',args[1]),false);
 assert.equal(await redeem(token,'ENROLL-A','https://example.invalid','enrollment-sub',args[0]),false);
 assert.equal(await redeem(expired,'ENROLL-A',issuer,'enrollment-expired',args[2]),false);
 await q("UPDATE nextos_auth.membership SET enabled=false WHERE identity_id='enroll-revoked'");
 assert.equal(await redeem(revoked,'ENROLL-A',issuer,'enrollment-revoked',args[2]),false);
 const results=await Promise.all([redeem(token,'ENROLL-A',issuer,'enrollment-sub',args[0]),
   redeem(token,'ENROLL-A',issuer,'enrollment-sub',args[0])]);
 assert.deepEqual(results.sort(),[false,true]);
 assert.equal(await signin('enrollment-sub'),true);
 assert.equal(await redeem(duplicate,'ENROLL-A',issuer,'enrollment-replacement',args[0]),false);
 assert.equal(await redeem(other,'ENROLL-B',issuer,'enrollment-sub',args[1]),false);
 assert.equal((await q("SELECT count(*)::int AS n FROM nextos_auth.membership WHERE identity_id='enroll-a' AND company_id='ENROLL-A' AND role='operations' AND enabled")).rows[0].n,1);
 assert.equal((await q("SELECT count(*)::int AS n FROM nextos_auth.google_staff_invitation WHERE consumed_at IS NOT NULL")).rows[0].n,1);
}
