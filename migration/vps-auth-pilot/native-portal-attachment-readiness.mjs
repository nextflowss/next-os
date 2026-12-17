// Read only. Check the same client-visible projection as portal-postgres.mjs.
// Do not reuse a normal session, disclose object identifiers or cache success.
const legacy=`SELECT link_hash,company_id,client_id,scope_type,scope_id,object_id,
 NULL::text AS version FROM nextos_portal_pilot.file_binding
 WHERE audience='client' AND approved`;
const versions=`SELECT link_hash,company_id,client_id,scope_type,scope_id,object_id,
 CASE WHEN approved_at<=now() THEN source_version END AS version FROM nextos_portal_pilot.approved_client_pdf_version
 WHERE revoked_at IS NULL`;
function inventory(versioned){
 return `SELECT l.link_hash AS "linkHash",l.company_id AS "empresaId",l.client_id AS "clientId",
 l.scope_type AS "scopeType",l.scope_id AS "scopeId",f.object_id AS "objectId",f.version,
 EXISTS(SELECT 1 FROM nextos_portal_pilot.file_binding p
   WHERE p.audience='production' AND p.object_id=f.object_id) AS restricted
 FROM nextos_portal_pilot.eligible_link l
 JOIN (${versioned?versions:legacy}) f USING(link_hash,company_id,client_id,scope_type,scope_id)
 ORDER BY l.link_hash,f.object_id LIMIT 10001`;
}

export function createPortalAttachmentProbe({pool,readPrivatePdf,versioned=false}){
 if(typeof pool?.query!=='function'||typeof versioned!=='boolean')throw TypeError('Invalid portal pool');
 const text=inventory(versioned);
 return async()=>{
  if(typeof readPrivatePdf!=='function')return false;
  try{
   const {rows}=await pool.query({text,query_timeout:1500});
   if(!Array.isArray(rows)||!rows.length||rows.length>10000)return false;
   const objects=new Set(),counts=new Map();
   const deadline=performance.now()+3800;
   for(const row of rows){
    const {objectId,restricted,version,linkHash,empresaId,clientId,scopeType,scopeId}=row;
    if(performance.now()>deadline||restricted!==false||objects.has(objectId))return false;
    objects.add(objectId);
    const n=(counts.get(linkHash)??0)+1;
    if(n>(versioned?100:1))return false;
    counts.set(linkHash,n);
    if(versioned?typeof version!=='string'||!version:version!==null)return false;
    const pdf=await readPrivatePdf(objectId,{linkHash,empresaId,clientId,scopeType,scopeId,
      kind:'client',...(versioned?{version}:{})});
    if(!Buffer.isBuffer(pdf)||pdf.length<5||!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))return false;
   }
   return performance.now()<=deadline;
  }catch{return false;}
 };
}
