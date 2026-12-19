import {randomBytes,createHash} from 'node:crypto';
export const portalSessionSeconds=900;
const sessionHash=token=>typeof token==='string'&&/^[A-Za-z0-9_-]{43}$/.test(token)
  ? createHash('sha256').update(token).digest('hex') : null;
// Uses the existing Next OS cryptography via an injected adapter.
// Repository methods must check tenant, client, contract validity and release state.
export function createPilotPortal({ repository, crypto, secret, admitPinAttempt }) {
  if (!secret || typeof admitPinAttempt !== 'function' ||
      !['createSession','scopeForSession','revokeSession'].every(name=>typeof repository?.[name]==='function')) throw new TypeError('PIN controls required');
  const valid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(value);
  // The legacy project prefix selects the exact project already granted by
  // link and session. It never looks up an additional record or extends access.
  const matchesScope=(scope, requestedScope) => requestedScope === undefined ||
    (valid(scope.scopeId) && ((scope.scopeType === 'cycle' && scope.scopeId === requestedScope) ||
    (scope.scopeType === 'project' && 'project:'+scope.scopeId === requestedScope)));
  async function acceptedScope(session, link, requestedCycle) {
    const hash=sessionHash(session);
    if (!hash || !valid(link)) return null;
    const scope=await repository.scopeForSession(hash,link);
    if (!scope) return null;
    return matchesScope(scope,requestedCycle)?scope:null;
  }
  return {
    async signOut(session){
      const hash=sessionHash(session);
      if(hash) await repository.revokeSession(hash);
    },
    async canAccess(session,link,requestedCycle){ return Boolean(await acceptedScope(session,link,requestedCycle)); },
    async readAccess(session,link,requestedCycle){
      const scope=await acceptedScope(session,link,requestedCycle);
      if(!scope)return {authenticated:false};
      if(repository.listApprovedClientPdfVersions){
        const clientPdfVersions=await repository.listApprovedClientPdfVersions(scope);
        return {authenticated:true,clientPdfAvailable:clientPdfVersions.length>0,clientPdfVersions};
      }
      const clientPdfAvailable=repository.hasApprovedClientPdf?await repository.hasApprovedClientPdf(scope):false;
      return {authenticated:true,clientPdfAvailable:clientPdfAvailable===true};
    },
    async signIn(link, pin, requestedCycle) {
      if (!valid(link) || typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return null;
      if (!await admitPinAttempt(link)) return null;
      const scope = await repository.activeScope(link);
      if (!scope || !await crypto.verifyPortalPin(pin, scope.clientId, scope.pinHash, secret)) return null;
      if(!matchesScope(scope,requestedCycle)) return null;
      const token=randomBytes(32).toString('base64url');
      return await repository.createSession(sessionHash(token),link,scope,portalSessionSeconds)?token:null;
    },
    async currentContract(session,link,requestedCycle){
      const scope=await acceptedScope(session,link,requestedCycle);
      return scope && repository.currentContract ? repository.currentContract(scope) : null;
    },
    async contractPdf(session,link,requestedCycle,documentId,kind){
      if(!valid(documentId))return null;
      const scope=await acceptedScope(session,link,requestedCycle);
      return scope && repository.contractPdf ? repository.contractPdf(scope,documentId,kind) : null;
    },
    async clientPdf(session, link, requestedCycle, versionId) {
      const scope=await acceptedScope(session,link,requestedCycle);
      if (!scope) return null;
      // Only this explicitly named operation is reachable from the customer surface.
      return versionId===undefined?repository.approvedClientPdf(scope):repository.approvedClientPdf(scope,versionId);
    },
  };
}
