// QA-only adapter. The typed database capability validates and locks the
// exact session/company/cycle; its result stays inside the existing server.
import {createHash} from 'node:crypto';
export async function loadNativeCycleLockedScope({db,token,companyId,cycleId,release=false}){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token)||
   ![companyId,cycleId].every(v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v)))return null;
 const tokenHash=createHash('sha256').update(token).digest('hex');
 const found=await db.query(
   release?'SELECT actor_id,company,profile,client FROM nextos_cycle_release.lock_scope($1,$2,$3)':'SELECT actor_id,company,profile,client FROM nextos_cycle_lock_qa.lock_scope($1,$2,$3)',
   [tokenHash,companyId,cycleId]);
 if(found.rows.length!==1)return null;
 const row=found.rows[0];
 return {user:{id:row.actor_id},company:row.company,profile:row.profile,client:row.client,
   lockedCompanyId:companyId,lockedCycleId:cycleId};
}
