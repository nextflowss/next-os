// Operator candidate only. The distinct database role cannot insert approvals
// and does not get access to the invitation issuer's schema or credentials.
const dbName=/^nextos_migration_[a-z0-9_]{1,42}$/;
const roleName='nextos_app_staff_approval';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x);
const ref=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22,160}$/.test(x);
const receiptId=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const checkedMs=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x)?Number(x):x;
const validMs=x=>Number.isSafeInteger(x)&&x>0;
const findSql='SELECT * FROM nextos_staff_approval.find_verified($1::text,$2::text,$3::text)';
const claimSql='SELECT nextos_staff_approval.claim_delivery($1::text,$2::text,$3::text,$4::text,$5::bigint,$6::uuid) AS claimed';
const roleSql=[
 'SELECT current_database() AS database, current_user AS role,',
 'session_user=current_user AND r.rolcanlogin AND NOT',
 '(r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)',
 'AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)',
 'AND NOT has_database_privilege(current_user,current_database(),\'CREATE,TEMP\')',
 'AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname!~\'^pg_\' AND n.nspname<>\'information_schema\'',
 ' AND (has_schema_privilege(current_user,n.oid,\'CREATE\') OR',
 ' (n.nspname NOT IN(\'public\',\'nextos_staff_approval\') AND has_schema_privilege(current_user,n.oid,\'USAGE\'))))',
 'AND has_schema_privilege(current_user,\'nextos_staff_approval\',\'USAGE\')',
 'AND NOT has_any_column_privilege(current_user,\'nextos_staff_approval.approval\',\'SELECT,INSERT,UPDATE,REFERENCES\')',
 'AND NOT has_table_privilege(current_user,\'nextos_staff_approval.approval\',\'DELETE,TRUNCATE,TRIGGER\')',
 'AND has_function_privilege(current_user,\'nextos_staff_approval.find_verified(text,text,text)\',\'EXECUTE\')',
 'AND has_function_privilege(current_user,\'nextos_staff_approval.claim_delivery(text,text,text,text,bigint,uuid)\',\'EXECUTE\') AS permitted',
 'FROM pg_roles r WHERE r.rolname=current_user',
].join(' ');

export async function openPrivateStaffApprovalStore({pool,database}={}){
 if(typeof pool?.query!=='function'||typeof database!=='string'||!dbName.test(database))throw Error('STAFF_APPROVAL_ISOLATED_STORE_REQUIRED');
 try{
  const {rows}=await pool.query(roleSql);
  if(rows.length!==1||rows[0]?.database!==database||rows[0]?.role!==roleName||rows[0]?.permitted!==true)
   throw Error('invalid_role');
 }catch{throw Error('STAFF_APPROVAL_ISOLATED_STORE_REQUIRED');}
 return {
  async findVerified(approvalRef,{identity,company}={}){
   if(!ref(approvalRef)||!id(identity)||!id(company))return null;
   const r=await pool.query(findSql,[approvalRef,identity,company]);
   const a=r.rows[0],expiresAtMs=checkedMs(a?.expires_ms);
   if(r.rows.length!==1||a?.approval_ref!==approvalRef||a.identity_id!==identity||a.company_id!==company
     ||!ref(a.recipient_ref)||!validMs(expiresAtMs))return null;
   return {status:'verified',approvalRef,identity,company,recipientRef:a.recipient_ref,channel:'private_verified',expiresAtMs};
  },
  async claimDelivery({approvalRef,identity,company,recipientRef,expiresAtMs,receipt}={}){
   if(!ref(approvalRef)||!id(identity)||!id(company)||!ref(recipientRef)||!validMs(expiresAtMs)||!receiptId(receipt))return false;
   const r=await pool.query(claimSql,[approvalRef,identity,company,recipientRef,expiresAtMs,receipt]);
   return r.rows.length===1&&r.rows[0]?.claimed===true;
  },
 };
}
