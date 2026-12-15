import {createHash,createHmac} from 'node:crypto';

const shape=/^[A-Za-z0-9_-]{1,120}$/;
const sessionShape=/^[A-Za-z0-9_-]{43}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const statusValues=['lead','ativo','pausado','encerrado'];
const typeValues=['pf','pj'];
// Original Cliente write allowlist; never accept identifiers, tenant, Drive,
// portal credentials, archive flags, ownership or server metadata from UI.
export const clientEditFields=Object.freeze([
 'tipo_pessoa','nome','razao_social','nome_fantasia','representante_legal_nome','cpf','cnpj',
 'cep','rua','numero','complemento','bairro','cidade','estado','email','telefone_whatsapp',
 'instagram','site','faturamento_mensal','investe_em_marketing','status','origem','origem_detalhada',
 'observacoes','duplicidade_sinalizada'
]);
const fields=new Set(clientEditFields);
const enums={
 tipo_pessoa:typeValues,status:statusValues,
 faturamento_mensal:['','Até R$10.000','Entre R$10.000 a R$50.000','Entre R$50.000 a R$100.000','Entre R$100.000 a R$500.000','Acima de R$500.000'],
 investe_em_marketing:['','Ainda não','Sim, de R$500 a R$2.000 / mês','Sim, de R$2.000 a R$10.000 / mês','Sim, de R$2.000 a R$5.000 / mês','Sim, de R$5.000 a R$10.000 / mês','Sim, acima de R$10.000 / mês']
};
class Rejection extends Error{constructor(status,code){super(code);this.status=status;this.code=code;}}
const reject=(status,code)=>{throw new Rejection(status,code);};
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const nonempty=x=>typeof x==='string'&&Boolean(x.trim());

export function normalizeClientPatch(patch){
 if(!plain(patch)||!Object.keys(patch).length||Object.keys(patch).some(k=>!fields.has(k)))reject(400,'invalid_patch');
 const out={};
 for(const key of Object.keys(patch).sort()){
  const value=patch[key];
  if(key==='duplicidade_sinalizada'){
   if(typeof value!=='boolean')reject(400,'invalid_patch');
   out[key]=value;continue;
  }
  if(typeof value!=='string'||value.includes('\0')||[...value].length>(key==='observacoes'?8000:key==='nome'?200:key==='email'?254:1000))
   reject(400,'invalid_patch');
  const trimmed=value.trim();
  if(Object.hasOwn(enums,key)&&!enums[key].includes(trimmed))reject(400,'invalid_patch');
  out[key]=trimmed;
 }
 return out;
}
export function applyClientPatch(current,patch){
 if(!plain(current)||(Object.hasOwn(current,'arquivado')&&current.arquivado!==false))reject(409,'client_not_editable');
 const next={...current,...normalizeClientPatch(patch)};
 if(!nonempty(next.nome)||!typeValues.includes(next.tipo_pessoa)||!statusValues.includes(next.status))reject(422,'client_data_incomplete');
 // Preserve the existing cliente.commands.js lifecycle rule, including PF/PJ,
 // address and at least one means of contact. Never manufacture missing data.
 if(next.status==='ativo'){
  const required=['nome','cep','rua','numero','cidade','estado',...(next.tipo_pessoa==='pj'?['razao_social','nome_fantasia','cnpj']:['cpf'])];
  if(required.some(k=>!nonempty(next[k]))||(!nonempty(next.email)&&!nonempty(next.telefone_whatsapp)))reject(422,'client_data_incomplete');
 }
 return next;
}
const authQuery=`SELECT i.id AS actor,c.payload,c.revision::text AS revision
 FROM nextos_auth.session s
 JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND i.credential_version=s.credential_version
 JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=$2 AND m.enabled AND m.role IN ('admin','commercial')
 JOIN nextos_read_model.staff_client_grant r ON r.company_id=m.company_id AND r.identity_id=m.identity_id
 JOIN nextos_native.crm_write_grant w ON w.company_id=m.company_id AND w.identity_id=m.identity_id
 JOIN nextos_native.crm_gate g ON g.company_id=m.company_id AND g.write_ready
 JOIN nextos_native.client c ON c.company_id=m.company_id AND c.client_id=$3 AND (NOT (c.payload ? 'arquivado') OR c.payload->'arquivado'='false'::jsonb)
 WHERE s.token_hash=$1 AND s.expires_at>now()`;
export const readClientSql=authQuery;
export const lockClientSql=authQuery+' FOR UPDATE OF c';
const digest=(key,domain,value)=>createHmac('sha256',key).update(domain+'\0'+value).digest('hex');
const tokenDigest=token=>createHash('sha256').update(token).digest('hex');
function scope(input){
 if(!input||typeof input.token!=='string'||!sessionShape.test(input.token)||typeof input.companyId!=='string'||!shape.test(input.companyId)||typeof input.clientId!=='string'||!shape.test(input.clientId))reject(403,'access_denied');
 return [tokenDigest(input.token),input.companyId,input.clientId];
}
function editablePayload(row){
 if(!plain(row?.payload)||typeof row.actor!=='string'||!shape.test(row.actor)||typeof row.revision!=='string'||!/^[1-9]\d*$/.test(row.revision)||!Number.isSafeInteger(Number(row.revision)))throw Error('Invalid canonical record');
 const result={};
 for(const k of clientEditFields){
  if(!Object.hasOwn(row.payload,k)||row.payload[k]===null)continue;
  const v=row.payload[k];
  if(k==='duplicidade_sinalizada'?typeof v!=='boolean':typeof v!=='string')throw Error('Invalid canonical field');
  result[k]=v;
 }
 return result;
}
// PostgreSQL driver adapter; the caller provisions the limited role.
export function postgresCrmTransaction(pool){
 if(typeof pool?.connect!=='function')throw TypeError('Dedicated PostgreSQL pool required');
 return async fn=>{
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   await client.query("SET LOCAL lock_timeout='5s'");
   await client.query("SET LOCAL statement_timeout='10s'");
   const result=await fn(client);
   await client.query('COMMIT');return result;
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
 };
}
// withTransaction must supply one dedicated transaction and commit only after
// the callback resolves. Any error rolls back both canonical and derived data.
export function createClientEditor({withTransaction,key,record}){
 if(typeof withTransaction!=='function'||typeof record!=='function'||!Buffer.isBuffer(key)||key.length!==32)throw TypeError('Dedicated transaction and privacy key required');
 const secret=Buffer.from(key);
 const translate=error=>{if(error instanceof Rejection)throw error;reject(503,'crm_unavailable');};
 return {
  async read(input){
   try{
    const params=scope(input);
    return await withTransaction(async db=>{
     const {rows}=await db.query(readClientSql,params);
     if(rows.length!==1){await record({action:'access',outcome:'denied'});reject(403,'access_denied');}
     const row=rows[0],data=editablePayload(row);
     await record({action:'access',outcome:'allowed',actorId:row.actor,companyId:input.companyId});
     return {clientId:input.clientId,revision:row.revision,data};
    });
   }catch(error){translate(error);}
  },
  async save(input){
   try{
    const params=scope(input);
    if(typeof input.revision!=='string'||!/^[1-9]\d*$/.test(input.revision)||!Number.isSafeInteger(Number(input.revision))||typeof input.commandId!=='string'||!uuid.test(input.commandId))reject(400,'invalid_command');
    const patch=normalizeClientPatch(input.patch);
    return await withTransaction(async db=>{
     const {rows}=await db.query(lockClientSql,params);
     if(rows.length!==1)reject(403,'access_denied');
     const row=rows[0];editablePayload(row);
     const companyRef=digest(secret,'company',input.companyId),actorRef=digest(secret,'actor',row.actor),
       clientRef=digest(secret,'client',input.companyId+'\0'+input.clientId);
     const fingerprint=digest(secret,'command',JSON.stringify([clientRef,input.revision,patch]));
     const identity=[companyRef,actorRef,input.commandId.toLowerCase()];
     const prior=await db.query('SELECT client_ref,fingerprint,revision::text AS revision FROM nextos_native.crm_command WHERE company_ref=$1 AND actor_ref=$2 AND command_id=$3::uuid',identity);
     if(prior.rows.length){
      if(prior.rows.length!==1||prior.rows[0].client_ref!==clientRef||prior.rows[0].fingerprint!==fingerprint)reject(409,'command_conflict');
      return {revision:prior.rows[0].revision,replayed:true};
     }
     if(row.revision!==input.revision)reject(409,'revision_conflict');
     const next=applyClientPatch(row.payload,patch);
     if(next.id!==input.clientId||next.empresa_id!==input.companyId)throw Error('Tenant mismatch');
     next.updated_date=new Date().toISOString();
     const saved=await db.query(`UPDATE nextos_native.client SET payload=$3::jsonb,revision=revision+1
      WHERE company_id=$1 AND client_id=$2 AND revision=$4::bigint AND EXISTS (
       SELECT 1 FROM nextos_auth.session s
       JOIN nextos_auth.identity i ON i.id=s.identity_id AND i.enabled AND i.credential_version=s.credential_version
       JOIN nextos_auth.membership m ON m.identity_id=i.id AND m.company_id=$1 AND m.enabled AND m.role IN ('admin','commercial')
       JOIN nextos_read_model.staff_client_grant r ON r.company_id=m.company_id AND r.identity_id=m.identity_id
       JOIN nextos_native.crm_write_grant w ON w.company_id=m.company_id AND w.identity_id=m.identity_id
       JOIN nextos_native.crm_gate g ON g.company_id=m.company_id AND g.write_ready
       WHERE s.token_hash=$5 AND s.expires_at>now()
      ) RETURNING revision::text AS revision`,
      [input.companyId,input.clientId,JSON.stringify(next),input.revision,params[0]]);
     if(saved.rowCount!==1)reject(409,'revision_conflict');
     const summary=await db.query(`UPDATE nextos_read_model.client_summary SET display_name=$3,person_type=$4,status=$5
      WHERE company_id=$1 AND client_id=$2 AND NOT archived AND display_name=$6 AND person_type=$7 AND status=$8`,
      [input.companyId,input.clientId,next.nome,next.tipo_pessoa,next.status,row.payload.nome,row.payload.tipo_pessoa,row.payload.status]);
     if(summary.rowCount!==1)throw Error('Projection mismatch');
     const revision=saved.rows[0].revision;
     const receipt=await db.query(`INSERT INTO nextos_native.crm_command(company_ref,actor_ref,command_id,client_ref,fingerprint,revision)
      VALUES($1,$2,$3::uuid,$4,$5,$6::bigint)`,[...identity,clientRef,fingerprint,revision]);
     if(receipt.rowCount!==1)throw Error('Audit unavailable');
     return {revision,replayed:false};
    });
   }catch(error){translate(error);}
  }
 };
}
