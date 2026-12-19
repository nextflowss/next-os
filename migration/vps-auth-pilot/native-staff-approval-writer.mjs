// Isolated operator component only. No default connection or provider trust.
// Implements the durable compare-and-record capability, not token verification,
// role provisioning, invite issuance, device key selection or HTTP access.
const role='nextos_app_staff_approval_writer';
const databaseName=/^nextos_migration_[a-z0-9_]{1,42}$/;
const ids=/^[A-Za-z0-9_-]{1,120}$/;
const refs=/^[A-Za-z0-9_-]{22,160}$/;
const fingerprint=/^[A-Za-z0-9_-]{43}$/;
const recipientRole=/^nextos_staff_recipient_[a-z0-9_]{1,30}$/;
const challenge=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fields=['approvalRef','reviewVersion','identity','company','profile','role','recipientRef','recipientRole',
 'channelRef','challengeId','expiresAtMs'];
const exact=(record)=>record&&Object.getPrototypeOf(record)===Object.prototype&&Reflect.ownKeys(record).length===fields.length&&
 fields.every(field=>{
  const d=Object.getOwnPropertyDescriptor(record,field);
  return d!==undefined&&Object.hasOwn(d,'value');
 });
const matches=(value,p)=>typeof value==='string'&&p.test(value);
const roleSql=`SELECT current_database() AS database,current_user AS role,
 session_user=current_user AND r.rolcanlogin
 AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
 AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)
 AND NOT has_database_privilege(current_user,current_database(),'CREATE,TEMP')
 AND has_schema_privilege(current_user,'nextos_staff_approval','USAGE')
 AND has_function_privilege(current_user,'nextos_staff_approval.record_device_verified_once(jsonb)','EXECUTE')
 AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
  AND (has_schema_privilege(current_user,n.oid,'CREATE') OR
    (n.nspname NOT IN ('public','nextos_staff_approval') AND has_schema_privilege(current_user,n.oid,'USAGE'))))
 AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='nextos_staff_approval' AND c.relkind IN ('r','p','v','m','f')
  AND (c.relowner=r.oid OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER')))
 AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='nextos_staff_approval'
   AND p.oid<>'nextos_staff_approval.record_device_verified_once(jsonb)'::regprocedure
   AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS permitted
 FROM pg_roles r WHERE r.rolname=current_user`;

function validBinding(record){
 return exact(record)&&matches(record.approvalRef,refs)&&matches(record.reviewVersion,refs)&&
  [record.identity,record.company,record.profile].every(x=>matches(x,ids))&&record.role==='producao'&&
  matches(record.recipientRef,fingerprint)&&matches(record.recipientRole,recipientRole)&&
  matches(record.channelRef,fingerprint)&&matches(record.challengeId,challenge)&&
  Number.isSafeInteger(record.expiresAtMs)&&record.expiresAtMs>0;
}

export function openPrivateStaffApprovalWriter({pool,database}={}){
 if(typeof pool?.connect!=='function'||!matches(database,databaseName))throw Error('STAFF_APPROVAL_WRITER_ISOLATED_REQUIRED');
 return Object.freeze({async recordDeviceVerifiedOnce(binding){
  if(!validBinding(binding))return false;
  // Snapshot synchronously, before waiting for a connection.
  const json=JSON.stringify(Object.fromEntries(fields.map(k=>[k,binding[k]])));
  let client,inTransaction=false,healthy=false;
  try{
   client=await pool.connect();
   await client.query('BEGIN');
   inTransaction=true;
   await client.query('SET LOCAL synchronous_commit=on');
   const checked=await client.query(roleSql);
   if(checked.rows?.length!==1||checked.rows[0]?.database!==database||checked.rows[0]?.role!==role||
    checked.rows[0]?.permitted!==true)return false;
   const result=await client.query('SELECT nextos_staff_approval.record_device_verified_once($1::jsonb) AS saved',[json]);
   if(result.rows?.length!==1||typeof result.rows[0]?.saved!=='boolean')throw Error('invalid_result');
   await client.query('COMMIT');
   inTransaction=false;healthy=true;
   return result.rows[0].saved;
  // A lost result after a write can still have committed. Do not log or
  // reconcile the binding automatically: caller reports unconfirmed and stops.
  }catch{throw Error('STAFF_APPROVAL_WRITER_UNCONFIRMED');}
  finally{
   if(inTransaction)try{await client.query('ROLLBACK');}catch{/* retire connection */}
   client?.release(!healthy);
  }
 }});
}
