import { eligiblePortalTarget, portalDateKey, portalProjectWindow } from '../../base44/shared/client-portal-scope.ts';

// Map reconciled source records. This does not provision a PIN or write data.
export async function derivePortalEntitlement({ type, item, contract, product, companyId, clientId, now = new Date() }) {
  if(!['cycle','project'].includes(type) || !item?.id || !companyId || !clientId) return null;
  const today=portalDateKey(now);
  const reference=type==='project'?'project:'+item.id:String(item.id);
  if(type==='cycle' && reference.startsWith('project:')) return null;
  const source={
    Contrato:{get:async key=>String(contract?.id)===key?contract:null},
    Catalogo:{get:async key=>String(product?.id)===key?product:null},
  };
  const eligible=await eligiblePortalTarget(source,reference,companyId,clientId,today,new Map(),item);
  if(!eligible) return null;
  if(type==='project'){
    const window=portalProjectWindow(item,contract,today);
    return {startsOn:window.start,endsOn:window.expiry,contractState:contract.status_contrato};
  }
  // A migration row without a reliable start is not provisioned.
  const startsOn=String(contract.data_inicio??'').slice(0,10);
  const parsed=new Date(startsOn+'T12:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0,10)!==startsOn) return null;
  return {startsOn,endsOn:null,contractState:'ativo'};
}