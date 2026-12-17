// Operator-side composition only. No route, default PostgreSQL connection,
// personal information, private key or plaintext invitation touches this sink.
const dbName=/^nextos_migration_[a-z0-9_]{1,42}$/;
const receiptId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const recipientRole=/^nextos_staff_recipient_[a-z0-9_]{1,30}$/;
const writerRole='nextos_app_staff_packet_writer';
const fields=['format','recipientRef','receipt','expiresAt','ephemeralSpki','salt','iv','ciphertext','tag'];
const packetFormat='nextos-staff-enrollment-sealed-v1';
const roleSql=`SELECT current_database() AS database, current_user AS role,
 session_user=current_user AND r.rolcanlogin
 AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
 AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid)
 AND NOT has_database_privilege(current_user,current_database(),'CREATE,TEMP')
 AND NOT EXISTS(SELECT 1 FROM pg_namespace n
  WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    AND (has_schema_privilege(current_user,n.oid,'CREATE') OR
      (n.nspname NOT IN('public','nextos_staff_packet') AND has_schema_privilege(current_user,n.oid,'USAGE'))))
 AND has_schema_privilege(current_user,'nextos_staff_packet','USAGE')
 AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='nextos_staff_packet' AND c.relkind IN ('r','p')
   AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER')))
 AS permitted,
 has_function_privilege(current_user,'nextos_staff_packet.put_once(jsonb)','EXECUTE') AS put,
 has_function_privilege(current_user,'nextos_staff_packet.take_once(uuid)','EXECUTE') AS take
 FROM pg_roles r WHERE r.rolname=current_user`;

const onlyPacket=p=>p&&Object.getPrototypeOf(p)===Object.prototype&&Object.keys(p).length===fields.length
 &&fields.every(field=>Object.hasOwn(p,field)&&typeof p[field]==='string'&&p[field].length<=219)
 &&p.format===packetFormat&&receiptId.test(p.receipt);

async function inConfirmedTransaction({pool,database,role,write},run){
 const client=await pool.connect();
 let transaction=false,healthy=false;
 try{
  await client.query('BEGIN');
  transaction=true;
  await client.query('SET LOCAL synchronous_commit=on');
  const r=await client.query(roleSql);
  if(r.rows.length!==1||r.rows[0].database!==database||r.rows[0].role!==role||
    r.rows[0].permitted!==true||r.rows[0].put!==write||r.rows[0].take!==!write)
   throw Error('invalid_role');
  const result=await run(client);
  await client.query('COMMIT');
  transaction=false;healthy=true;
  return result;
 }finally{
  if(transaction)try{await client.query('ROLLBACK');}catch{/* retire this connection below */}
  client.release(!healthy);
 }
}

export function openPrivateStaffPacketWriter({pool,database}={}){
 if(typeof pool?.connect!=='function'||typeof database!=='string'||!dbName.test(database))
  throw Error('STAFF_PACKET_ISOLATED_WRITER_REQUIRED');
 return {async putOnce(packet){
  try{
   if(!onlyPacket(packet))return false;
   return await inConfirmedTransaction({pool,database,role:writerRole,write:true},async client=>{
    const r=await client.query('SELECT nextos_staff_packet.put_once($1::jsonb) AS saved',[JSON.stringify(packet)]);
    return r.rows.length===1&&r.rows[0]?.saved===true;
   });
  }catch{return false;}
 }};
}

export function openPrivateStaffPacketRecipient({pool,database,role}={}){
 if(typeof pool?.connect!=='function'||typeof database!=='string'||!dbName.test(database)||
   typeof role!=='string'||!recipientRole.test(role))throw Error('STAFF_PACKET_ISOLATED_RECIPIENT_REQUIRED');
 return {async takeOnce(receipt){
  try{
   if(typeof receipt!=='string'||!receiptId.test(receipt))return null;
   return await inConfirmedTransaction({pool,database,role,write:false},async client=>{
    const r=await client.query('SELECT nextos_staff_packet.take_once($1::uuid) AS packet',[receipt]);
    const p=r.rows[0]?.packet;
    return r.rows.length===1&&onlyPacket(p)&&p.receipt===receipt?JSON.stringify(p):null;
   });
  }catch{return null;}
 }};
}
