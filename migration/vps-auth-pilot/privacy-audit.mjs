import { createHmac, randomUUID } from 'node:crypto';
const outcomes = Object.freeze({ password: ['ok','invalid','busy'], federation: ['ok','invalid'], access: ['allowed','denied'], logout: ['ok'] });
const providers = new Set(['google','microsoft','apple']);
const ref = (key, kind, value) => {
  if (typeof value !== 'string' || !value || value.length > 255) throw new TypeError('Invalid internal reference');
  return createHmac('sha256',key).update(kind+'\0'+value).digest('hex');
};
export function createPrivacyAudit({key, append, now = Date.now}) {
  if (!Buffer.isBuffer(key) || key.length < 32 || typeof append !== 'function') throw new TypeError('Dedicated audit key and sink required');
  const secret = Buffer.from(key);
  return async event => {
    if (!event || Object.keys(event).some(k=>!['action','outcome','provider','actorId','companyId'].includes(k))) throw new TypeError('Unapproved audit field');
    const {action,outcome,provider,actorId,companyId}=event;
    if (!Object.hasOwn(outcomes,action) || !outcomes[action].includes(outcome)) throw new TypeError('Unapproved audit event');
    if (provider !== undefined && (action!=='federation' || !providers.has(provider))) throw new TypeError('Unapproved provider');
    const identified=action==='access' && outcome==='allowed';
    if (!identified && (actorId!==undefined || companyId!==undefined)) throw new TypeError('Unapproved identity data');
    const record={id:randomUUID(),occurredAt:new Date(now()),action,outcome,provider:provider??null,
      actorRef:identified?ref(secret,'actor',actorId):null,companyRef:identified?ref(secret,'company',companyId):null};
    await append(record);
  };
}
export const appendStatement = `INSERT INTO nextos_privacy.auth_event (id,occurred_at,action,outcome,provider,actor_ref,company_ref)
VALUES ($1,$2,$3,$4,$5,$6,$7)`;
export function postgresAuditAppend(pool) {
  return async e=>{
    const result=await pool.query(appendStatement,[e.id,e.occurredAt,e.action,e.outcome,e.provider,e.actorRef,e.companyRef]);
    if (result.rowCount!==1) throw Error('Audit unavailable');
  };
}
// Explicit retention review only. No deletion, no export of individual records.
export async function previewRetention(pool,{auditDays,now=Date.now()}) {
  if(!Number.isSafeInteger(auditDays)||auditDays<1||auditDays>3650||!Number.isFinite(now)) throw new TypeError('Explicit approved retention required');
  const cutoff=new Date(now-auditDays*86400000);
  const {rows}=await pool.query(`SELECT count(*)::text AS candidates FROM nextos_privacy.auth_event WHERE occurred_at<$1 AND NOT legal_hold`,[cutoff]);
  if(!/^\d+$/.test(rows?.[0]?.candidates??'')) throw Error('Retention review unavailable');
  return {cutoff:cutoff.toISOString(),candidates:rows[0].candidates};
}
// An internal decorator. Only use with the trusted session service and a durable sink.
// It must be connected before exposing any staff login route.
export function auditStaffAuth({sessions,federation,record}) {
  if(typeof record!=='function'||!['signIn','getAccess','signOut'].every(k=>typeof sessions?.[k]==='function')) throw new TypeError('Session service and audit required');
  async function login(action,provider,operation) {
    const result=await operation();
    try { await record({action,outcome:result.outcome,...(provider?{provider}:{})}); }
    catch { if(result.outcome==='ok') await sessions.signOut(result.token); throw Error('Audit unavailable'); }
    return result;
  }
  return {
    signIn:(email,password)=>login('password',undefined,()=>sessions.signIn(email,password)),
    async completeFederation(provider,context){
      if(!providers.has(provider)||!federation) return {outcome:'invalid'};
      return login('federation',provider,()=>federation.complete(provider,context));
    },
    async getAccess(token,company){
      const access=await sessions.getAccess(token,company);
      if(access&&access.companyId!==company) throw Error('Access scope mismatch');
      await record(access?{action:'access',outcome:'allowed',actorId:access.userId,companyId:access.companyId}:{action:'access',outcome:'denied'});
      return access;
    },
    async signOut(token){await sessions.signOut(token);await record({action:'logout',outcome:'ok'});}
  };
}
