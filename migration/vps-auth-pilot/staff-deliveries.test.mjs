import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createStaffDeliveries, projectDeliverySource,localDeliveryDay} from './staff-deliveries.mjs';
const origin='https://nextflowss.com',path='/api/v1/staff/deliveries';
const token='__Host-nextos_staff='+'A'.repeat(43);
const knownProjects=new Set(['A/project']);
const row={id:'piece',empresa_id:'A',projeto_id:'project',nome_peca:'Reel teste',status_da_peca:'producao',arquivado:false,publicado:false,prazo:'2026-12-14',roteiro_drive_url:'not-exported'};
test('day changes at midnight in São Luís',()=>{
 assert.equal(localDeliveryDay(new Date('2026-12-15T02:59:59.999Z')),'2026-12-14');
 assert.equal(localDeliveryDay(new Date('2026-12-15T03:00:00Z')),'2026-12-15');
});
test('maps only authorized schema and never falls back by client or name',()=>{
 const p=r=>projectDeliverySource(r,{knownProjects});
 assert.deepEqual(p(row).value,{id:'piece',companyId:'A',projectId:'project',title:'Reel teste',status:'producao',dueOn:'2026-12-14',archived:false});
 assert.equal(p({...row,id:123}).reason,'identidade_invalida');
 assert.equal(p({...row,empresa_id:'B'}).reason,'projeto_nao_reconciliado');
 assert.equal(p({...row,projeto_id:null,ciclo_mensal_id:'c1'}).reason,'projeto_nao_reconciliado');
 assert.equal(p({...row,prazo:'2026-02-29'}).reason,'prazo_invalido');
 assert.equal(p({...row,prazo:'2028-02-29'}).value.dueOn,'2028-02-29');
 assert.equal(p({...row,publicado:true}).reason,'publicacao_divergente');
});
function driver(db){
 const seen=[];
 const handle=createStaffDeliveries({origin,now:()=>new Date('2026-12-15T02:59:59Z'),pool:{query:(sql,args)=>{seen.push({sql,args});return db(args);}}});
 return {seen,async run({url=path+'?company=A&project=project',cookie=token,method='GET',encrypted=true}={}){
  const r={};await handle({url,method,headers:{host:'nextflowss.com',cookie},socket:{encrypted}},
    {writeHead(status,headers){Object.assign(r,{status,headers});},end(b){r.body=JSON.parse(b);}});
  return r;
 }};
}
test('guards input and session before database reads',async()=>{
 const x=driver(()=>{throw Error('unexpected');});
 for(const opts of [{cookie:'__Host-nextos_portal_pilot=anything'},{cookie:token+'; '+token},{encrypted:false}]) assert.equal((await x.run(opts)).status,403);
 assert.equal((await x.run({method:'POST'})).status,405);
 for(const s of ['&project=b','&day=2020-01-01','&view=outro','&after=','&company=B']) assert.equal((await x.run({url:path+'?company=A&project=project'+s})).status,400);
 assert.equal(x.seen.length,0);
});
test('routes scopes and filters to SQL and strips unapproved fields',async()=>{
 const x=driver(()=>({rows:[{granted:true,records:[{id:'piece',title:'Reel teste',dueOn:'2026-12-14',status:'aprovado',privateUrl:'not-exported'}]}]}));
 for(const view of ['hoje','atrasados']){
  const r=await x.run({url:path+'?company=A&project=project&view='+view});
  assert.equal(r.status,200);assert.equal(r.headers['Cache-Control'],'no-store');
  assert.deepEqual(r.body.records,[{id:'piece',title:'Reel teste',dueOn:'2026-12-14',status:'aprovado'}]);
 }
 assert.deepEqual(x.seen.map(s=>s.args.slice(1)),[['A','project','','hoje','2026-12-14'],['A','project','','atrasados','2026-12-14']]);
 assert.match(x.seen[0].sql,/staff_delivery_item_grant/);
});
test('distinguishes denial, unavailable and empty results',async()=>{
 for(const [answer,status] of [[{rows:[{granted:false}]},403],[{rows:[]},503],[{rows:[{granted:true,records:[]}]},200]])
  assert.equal((await driver(()=>answer).run()).status,status);
});
