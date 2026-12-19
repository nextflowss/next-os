// Run only on the VPS with existing read-only DB access. No writes, no server,
// no credentials, no temp files of operational data. See operator runbook.
import {readFileSync} from 'node:fs';
import {cyclePieceEvidenceSql,evaluateCyclePieceEvidence,projectCyclePieceReconciliation} from './native-cycle-piece-metadata-preflight.mjs';

const expected = 13;
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(value);
const select = cyclePieceEvidenceSql.replaceAll('$1','source.company').replaceAll('$2','ref.record_id');
const additional = ` || jsonb_build_object(
 'client',(SELECT z.payload FROM nextos_native.client z
  WHERE z.company_id=source.company AND z.client_id=evidence.cycle->>'cliente_id'),
 'contract',(SELECT k.payload FROM nextos_native.operational_record k
  WHERE k.company_id=source.company AND k.resource='Contrato' AND k.record_id=evidence.cycle->>'contrato_id'),
 'gate',(SELECT g.enabled FROM nextos_native.cycle_reconciliation_gate g
  WHERE g.company_id=source.company AND g.cycle_id=ref.record_id))`;
const reportSql = (plan=false) => `
BEGIN READ ONLY;
SET LOCAL statement_timeout = '45s';
SET LOCAL TIME ZONE 'UTC';
WITH source AS (SELECT :'company'::text AS company), refs AS MATERIALIZED (
 SELECT r.record_id,r.payload->'arquivado'='true'::jsonb AS archived
 FROM nextos_native.operational_record r
 JOIN nextos_native.operational_company c USING(company_id)
 JOIN source s ON s.company=r.company_id
 WHERE c.read_ready AND r.resource='CicloMensal'
 ORDER BY r.record_id LIMIT ${expected+1}
), counted AS (SELECT count(*)::int AS total FROM refs)
SELECT jsonb_build_object(
 'company',s.company,'asOf',statement_timestamp(),'cycleCount',t.total,'cycles',(
  SELECT COALESCE(jsonb_agg(jsonb_build_object('cycleId',ref.record_id,'archived',ref.archived,'row',
    CASE WHEN ref.archived IS TRUE THEN NULL ELSE (SELECT to_jsonb(evidence)${plan?additional:''} FROM (${select}) evidence) END)),'[]'::jsonb)
  FROM source CROSS JOIN (SELECT refs.record_id,refs.archived FROM refs WHERE t.total=${expected}) ref
 ))::text
FROM source s CROSS JOIN counted t;
ROLLBACK;
`;

function summarize(message,plan=false){
 const {company,asOf,cycleCount,cycles}=message;
 const now=new Date(asOf);
 if(!id(company)||!Number.isInteger(cycleCount)||!Number.isFinite(now.getTime())||
    !Array.isArray(cycles))throw Error('BAD_SNAPSHOT');
 if(cycleCount!==expected) return {readOnly:true,expectedCycles:expected,foundCyclesAtMost14:cycleCount,snapshotMatched:false};
 if(cycles.length!==expected||new Set(cycles.map(entry=>entry.cycleId)).size!==expected)throw Error('INCOMPLETE_SNAPSHOT');
 const totals={readOnly:true,snapshotMatched:true,cycles:expected,cyclesArchived:0,cyclesWithEligiblePieces:0,piecesConfirmed:0,piecesEligible:0,blocksByCycle:{},blocksByPiece:{}};
 if(plan) totals.reconciliation={safePlans:0,enabledSafePlans:0,piecesEligibleAfter:0,piecesEligibleAfterEnabled:0,blocked:{}};
 for(const entry of cycles){
  if(entry.archived===true){totals.cyclesArchived++;continue;}
  const counts=evaluateCyclePieceEvidence({company,cycleId:entry.cycleId,row:entry.row,now});
  totals.piecesConfirmed+=counts.total;
  totals.piecesEligible+=counts.eligible;
  totals.cyclesWithEligiblePieces+=Number(counts.eligible>0);
  if(counts.scope!=='confirmed')totals.blocksByCycle[counts.scope]=(totals.blocksByCycle[counts.scope]||0)+1;
  if(plan){
   const result=projectCyclePieceReconciliation({company,cycleId:entry.cycleId,row:entry.row,now});
   const r=totals.reconciliation;
   if(result.block)r.blocked[result.block]=(r.blocked[result.block]||0)+1;
   if(result.safePlan)r.safePlans++;
   if(result.safePlan&&result.gateOpen)r.enabledSafePlans++;
   r.piecesEligibleAfter+=result.eligibleAfter;
   if(result.gateOpen)r.piecesEligibleAfterEnabled+=result.eligibleAfter;
  }
  for(const [reason,count] of Object.entries(counts.blockers))
   totals.blocksByPiece[reason]=(totals.blocksByPiece[reason]||0)+count;
 }
 return totals;
}
try {
 const mode=process.argv[2];
 if(mode==='sql'||mode==='plan-sql') process.stdout.write(reportSql(mode==='plan-sql'));
 else if(mode==='summarize'||mode==='plan-summarize') {
  const rows=readFileSync(0,'utf8').trim();
  if(rows.length>32_000_000)throw Error('SNAPSHOT_LIMIT');
  process.stdout.write(JSON.stringify(summarize(JSON.parse(rows),mode==='plan-summarize'))+'\n');
 } else throw Error('MODE_REQUIRED');
} catch {
 // Never echo malformed input or DB payload.
 process.stderr.write('NEXTOS_CYCLE_PIECE_READONLY_PREFLIGHT_FAILED\n');
 process.exitCode=1;
}
