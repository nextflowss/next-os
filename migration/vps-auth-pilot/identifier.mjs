import { createHash,createHmac } from 'node:crypto';

export function normalizePortalIdentifier(raw){
  if(typeof raw!=='string'||raw.length>254)return null;
  const value=raw.trim().toLowerCase();
  if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))return 'email:'+value;
  if(!/^[a-z0-9.\-\/ ]+$/.test(value))return null;
  const key=value.replace(/[.\-\/ ]/g,'');
  if(/^\d{11}$/.test(key))return 'cpf:'+key;
  // 12 ASCII letters/digits + two numeric check digits; stable for legacy IDs.
  if(/^[a-z0-9]{12}\d{2}$/.test(key))return 'cnpj:'+key;
  return null;
}
const mac=(key,tag,v)=>createHmac('sha256',key).update(tag+'\0'+v);
export function identifierDigest(key,id){
  const normalized=normalizePortalIdentifier(id);
  return normalized?mac(key,'nextos-pilot-identifier-v1',normalized).digest('hex'):null;
}
export function derivedPortalLink(key,nonce){
  return mac(key,'nextos-pilot-login-link-v1',String(nonce)).digest('base64url');
}
export const lookupIdentifierStatement=`SELECT i.reference_nonce AS "nonce",i.link_hash AS "linkHash"
  FROM nextos_portal_pilot.login_identifier i JOIN nextos_portal_pilot.access_link a
  USING(link_hash,company_id,client_id,scope_type,scope_id)
  WHERE i.identifier_hmac=$1 AND a.enabled AND a.expires_at>now()
  ORDER BY i.link_hash LIMIT 2`;
export function createIdentifierLogin(pool,key){
  if(!Buffer.isBuffer(key)||key.length<32)throw new TypeError('Separate 256-bit identifier key required');
  return async value=>{
    const digest=identifierDigest(key,value);
    if(!digest)return null;
    const {rows}=await pool.query(lookupIdentifierStatement,[digest]);
    // No account list is returned without a separate, verified selection contract.
    if(rows.length!==1)return null;
    const link=derivedPortalLink(key,rows[0].nonce);
    return createHash('sha256').update(link).digest('hex')===rows[0].linkHash?link:null;
  };
}
