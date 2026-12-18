import { isDeepStrictEqual } from 'node:util';

const collections=['ContratoDocumento','ContratoAceiteEletronico','CycleShare'];
const ref=v=>typeof v==='string'&&v.length>0?v:null;
const same=(a,b)=>ref(a)!==null&&a===b;
const scope=(cycle,project)=>ref(cycle)&&!ref(project)?['cycle',cycle]:ref(project)&&!ref(cycle)?['project',project]:null;

function index(rows){
  const byId=new Map(), duplicates=new Set();
  let invalid=0;
  for(const row of rows){
    if(!ref(row?.id)){invalid++;continue;}
    if(byId.has(row.id)) duplicates.add(row.id);
    else byId.set(row.id,row);
  }
  return {byId,duplicates,invalid};
}
function selectedShareFields(row){
  // The link secret is neither needed nor compared for historical evidence.
  const {id,empresa_id,client_id,cycle_id,project_id,enabled,revoked_at}=row;
  return {id,empresa_id,client_id,cycle_id,project_id,enabled,revoked_at};
}

// Run only in a trusted local audit process. Input values must preserve the
// original JSON, not a client-facing projection. Returns only aggregate counts.
// Never grants portal access, verifies a signature, or renders legal evidence.
export function auditRestoredAcceptances(source,restored){
  const result={complete:false,collections:{},accepted:{source:0,matchedHistory:0,revokedHistoricalShare:0,otherLiveScope:0,unresolved:0}};
  const indices={};
  for(const name of collections){
    const left=source?.[name],right=restored?.[name];
    if(!Array.isArray(left)||!Array.isArray(right)){
      result.collections[name]={available:false};
      continue;
    }
    const a=index(left),b=index(right);
    indices[name]={a,b};
    const compare=name==='CycleShare'?selectedShareFields:x=>x;
    let missing=0,mismatched=0,extra=0;
    for(const [id,row] of a.byId){
      if(!b.byId.has(id)) missing++;
      else if(!isDeepStrictEqual(compare(row),compare(b.byId.get(id)))) mismatched++;
    }
    for(const id of b.byId.keys()) if(!a.byId.has(id)) extra++;
    result.collections[name]={available:true,source:left.length,restored:right.length,missing,mismatched,extra,
      invalid:a.invalid+b.invalid,duplicates:a.duplicates.size+b.duplicates.size};
  }

  if(collections.some(n=>!indices[n])) return result;
  const receipts=indices.ContratoAceiteEletronico.b.byId;
  const docs=indices.ContratoDocumento.b.byId;
  const shares=indices.CycleShare.b.byId;
  for(const row of indices.ContratoAceiteEletronico.a.byId.values()){
    if(row.status!=='aceito') continue;
    result.accepted.source++;
    const receipt=receipts.get(row.id);
    const doc=receipt&&docs.get(receipt.contrato_documento_id);
    const share=receipt&&shares.get(receipt.cycle_share_id);
    const acceptedScope=receipt&&scope(receipt.ciclo_mensal_id,receipt.projeto_id);
    const shareScope=share&&scope(share.cycle_id,share.project_id);
    if(!isDeepStrictEqual(row,receipt)||!doc||!share||!acceptedScope||
      !isDeepStrictEqual(acceptedScope,shareScope)||
      !same(receipt.empresa_id,doc.empresa_id)||!same(receipt.empresa_id,share.empresa_id)||
      !same(receipt.cliente_id,doc.cliente_id)||!same(receipt.cliente_id,share.client_id)||
      !same(receipt.contrato_id,doc.contrato_id)||!same(receipt.document_version,doc.document_version)||
      !same(receipt.document_hash,doc.document_hash)){
      result.accepted.unresolved++;
      continue;
    }
    result.accepted.matchedHistory++;
    if(share.enabled===false&&share.revoked_at){
      result.accepted.revokedHistoricalShare++;
      if([...shares.values()].some(other=>{
        const otherScope=scope(other.cycle_id,other.project_id);
        return other.enabled===true&&!other.revoked_at&&otherScope&&
          other.empresa_id===receipt.empresa_id&&other.client_id===receipt.cliente_id&&
          !isDeepStrictEqual(otherScope,acceptedScope);
      })) result.accepted.otherLiveScope++;
    }
  }
  result.complete=result.accepted.unresolved===0&&Object.values(result.collections)
    .every(c=>c.available&&!c.missing&&!c.mismatched&&!c.extra&&!c.invalid&&!c.duplicates);
  return result;
}
