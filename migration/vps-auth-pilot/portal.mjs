// Uses the existing Next OS cryptography via an injected adapter.
// Repository methods must check tenant, client, contract validity and release state.
export function createPilotPortal({ repository, crypto, secret, admitPinAttempt }) {
  if (!secret || typeof admitPinAttempt !== 'function') throw new TypeError('PIN controls required');
  const valid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(value);
  const matchesCycle=(scope, requestedCycle) => requestedCycle === undefined ||
    (valid(requestedCycle) && scope.scopeType === 'cycle' && scope.scopeId === requestedCycle);
  async function acceptedScope(session, link, requestedCycle) {
    if (!session || !valid(link)) return null;
    const scope=await repository.activeScope(link);
    if (!scope || !await crypto.verifyPortalSession(session, {...scope, token:link}, secret)) return null;
    return matchesCycle(scope,requestedCycle)?scope:null;
  }
  return {
    async canAccess(session,link,requestedCycle){ return Boolean(await acceptedScope(session,link,requestedCycle)); },
    async readAccess(session,link,requestedCycle){
      const scope=await acceptedScope(session,link,requestedCycle);
      if(!scope)return {authenticated:false};
      const clientPdfAvailable=repository.hasApprovedClientPdf?await repository.hasApprovedClientPdf(scope):false;
      return {authenticated:true,clientPdfAvailable:clientPdfAvailable===true};
    },
    async signIn(link, pin, requestedCycle) {
      if (!valid(link) || typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return null;
      if (!await admitPinAttempt(link)) return null;
      const scope = await repository.activeScope(link);
      if (!scope || !await crypto.verifyPortalPin(pin, scope.clientId, scope.pinHash, secret)) return null;
      if(!matchesCycle(scope,requestedCycle)) return null;
      return crypto.issuePortalSession({...scope, token:link, secret, ttlSeconds:900});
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
    async clientPdf(session, link, requestedCycle) {
      const scope=await acceptedScope(session,link,requestedCycle);
      if (!scope) return null;
      // Only this explicitly named operation is reachable from the customer surface.
      return repository.approvedClientPdf(scope);
    },
  };
}
