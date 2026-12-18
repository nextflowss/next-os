import { portalDateKey } from '../../base44/shared/client-portal-scope.ts';
import { derivePortalEntitlement } from './entitlement.mjs';

const str=value=>typeof value==='string'?value.trim():'';
const validDay=day=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const at=new Date(day+'T12:00:00Z');
  return Number.isFinite(+at)&&at.toISOString().slice(0,10)===day;
};

// Private dry-run input: source records already joined by exact identifiers.
// Output contains no source objects, credentials, URLs or tokens. No writes.
export async function previewPortalProvisioning(rows, {now = new Date()} = {}) {
  if(!Array.isArray(rows)) throw new TypeError('Reconciled source rows required');
  const today=portalDateKey(now);
  const counts=new Map();
  for(const {share} of rows){
    const ref=str(share?.id);
    counts.set(ref,(counts.get(ref)??0)+1);
  }
  return Promise.all(rows.map(async ({share,item,contract,product,linkExpiresAt})=>{
    const shareId=str(share?.id);
    const projectId=str(share?.project_id), cycleId=str(share?.cycle_id);
    const type=projectId&&!cycleId?'project':cycleId&&!projectId?'cycle':null;
    const scopeId=type==='project'?projectId:type==='cycle'?cycleId:null;
    const hold=reason=>({shareId,type,scopeId,status:'hold',reason});
    if(!shareId||counts.get(shareId)!==1) return hold('invalid_or_duplicate_share');
    if(share.enabled!==true || share.revoked===true || share.revoked_at) return hold('disabled_or_revoked');
    if(!type) return hold('invalid_scope');
    if(!item || str(item.id)!==scopeId) return hold('unresolved_scope');
    const companyId=str(share.empresa_id),clientId=str(share.client_id);
    if(!companyId||!clientId) return hold('missing_owner');
    const entitlement=await derivePortalEntitlement({type,item,contract,product,companyId,clientId,now});
    if(!entitlement) return hold('ineligible_or_unresolved_contract');
    const end=str(contract.data_fim).slice(0,10);
    if(type==='cycle' && contract.renovacao===false && validDay(end) && end<today)
      return hold('active_past_end_without_renewal');
    // The source link lifetime is independent of the contract window.
    // Validate a proposed expiry when supplied; never extend it here.
    if(linkExpiresAt!==undefined){
      const raw=str(linkExpiresAt), expiry = new Date(raw);
      if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(raw) ||
         !validDay(raw.slice(0,10)) || !Number.isFinite(+expiry) || expiry<=now) return hold('invalid_or_expired_link_lifetime');
      if(entitlement.endsOn && portalDateKey(expiry)<=entitlement.endsOn)
        return hold('link_lifetime_truncates_project_window');
    }
    return {shareId,type,scopeId,status:'relation_candidate',entitlement,
      linkLifetimeChecked:linkExpiresAt!==undefined};
  }));
}
