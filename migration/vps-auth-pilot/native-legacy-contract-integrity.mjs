import {createHash, timingSafeEqual} from 'node:crypto';
const individualFields=Object.freeze([
 'contrato_id','cliente_id','numero_contrato','nome_contrato',
 'document_version','template_version','generated_at','generated_by','generated_by_name',
 'contratada_snapshot','contratante_snapshot','scope_snapshot',
 'financial_snapshot','term_snapshot','clauses_options_snapshot'
]);
const consolidationFields=Object.freeze(['tipo_documento','contratos_ids','consolidacao_chave','contratos_snapshot']);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function sortCanonical(value){
 if(Array.isArray(value))return value.map(sortCanonical);
 if(!object(value))return value;
 return Object.fromEntries(Object.keys(value).sort().map(k=>[k,sortCanonical(value[k])]));
}
function matches(document,fields){
 const payload=Object.fromEntries(fields.map(field=>[field,document[field]]));
 const calculated=createHash('sha256').update(JSON.stringify(sortCanonical(payload))).digest();
 return timingSafeEqual(calculated,Buffer.from(document.document_hash,'hex'));
}
const absent=v=>v===undefined||v===null;
const emptyDefault=v=>absent(v)||Array.isArray(v)&&v.length===0;

// Only for read-only historical review. This verifies a canonical JSON
// snapshot, not PDF bytes, receipt authenticity, owner scope or entitlement.
export function verifyNativeContractSnapshotIntegrity(document){
 try{
  if(!object(document)||document.template_version!=='next_contract_v1'||
    typeof document.document_hash!=='string'||!/^[a-f0-9]{64}$/.test(document.document_hash))
   return 'unverified';
  if(matches(document,[...individualFields,...consolidationFields]))return 'canonical_current';
  if(!(absent(document.tipo_documento)||document.tipo_documento==='individual')||
     !emptyDefault(document.contratos_ids)||!emptyDefault(document.contratos_snapshot)||
     !(absent(document.consolidacao_chave)||document.consolidacao_chave===''))
   return 'unverified';
  return matches(document,individualFields)?'canonical_legacy_individual':'unverified';
 }catch{return 'unverified';}
}
