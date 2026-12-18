import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:https';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {build} from 'esbuild';
import {pathToFileURL} from 'node:url';
import {createNativeOperationalHttp} from '../../native-operational-http.mjs';
import {runCycleProgressPreview} from '../../native-cycle-progress-preview.mjs';
import {cycleReleaseRoleCheck} from '../../native-cycle-release-policy.mjs';
import {createCycleConfirmationQaDispatch} from '../../native-cycle-confirmation-qa-dispatch.mjs';

const [, ,dir, chromiumPath, playwrightEntry]=process.argv;
assert.match(dir,/^\/dev\/shm\/nextos-cycle-lock-pg16\.[a-z0-9_]+$/);
const replies=createInterface({input:process.stdin})[Symbol.asyncIterator]();
let queue=Promise.resolve();
const query=(sql,args=[],inspect=false)=>{
 const call=queue.then(async()=>{
  process.stdout.write(JSON.stringify({sql,args,inspect})+'\n');
  const msg=JSON.parse((await replies.next()).value);
  if(msg.error)throw Object.assign(Error(msg.message),{code:msg.error});
  return msg;
 });
 queue=call.catch(()=>{});
 return call;
};
const db={query};
let clockInstant='2026-12-18T12:00:00Z';
const executeOperational=async({token,body})=>{
 try{
  if(body?.operation!=='preview_cycle_progress')return Response.json({}, {status:404});
  if(token!=='a'.repeat(43)||body.empresaId!=='A'||body.id!=='cy')return Response.json({}, {status:403});
  const result=await runCycleProgressPreview({db,body,scope:{profile:{papel:'admin',modulos_habilitados:['ciclos','pecas','tarefas'],status:'ativo',arquivado:false},company:{plano:'start'}},clock:()=>new Date('2026-12-18T12:00:00Z')});
  return Response.json(result);
 }catch(e){return Response.json({code:e.code??'UNEXPECTED'}, {status:e.status??503});}
};
const release=process.env.NEXTOS_QA_RELEASE==='1';
const multiScope=process.env.NEXTOS_QA_CYCLE_LIST==='1';
if(release){
 const role=await query(cycleReleaseRoleCheck);
 assert.deepEqual(role.rows,[{database:'nextos_migration_cycle_qa_disposable',allowed:true}]);
}
const accept=createCycleConfirmationQaDispatch({executeOperational,
 ...(release?{releaseScope:{companyId:'A',...(multiScope?{cycleIds:['cy','cy2']}:{cycleId:'cy'}),actorId:'ida',profileId:'pfa'}}:{}),key:randomBytes(32),clock:()=>new Date(clockInstant),
 withTransaction:async fn=>{
  await query('BEGIN');
  try{const result=await fn(db);await query('COMMIT');return result;}
  catch(e){await query('ROLLBACK');throw e;}
 }});
const html=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>QA — Recálculo de ciclos</title><main><button id="open">Abrir ciclo</button><div id="native-preview"></div></main>
 <script src="/preview.js"></script></html>`;
const bundle=await build({
 stdin:{contents:`import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {NativeCycleProgressPreview as Preview} from '@/features/os/ciclos/NativeCycleProgressPreview.jsx';
 const root=createRoot(document.getElementById('native-preview'));
 document.getElementById('open').addEventListener('click',()=>root.render(
 React.createElement(Preview,{empresaId:'A',cycleId:'cy',enableCycleConfirmation:location.search!=='?off',onClose:()=>root.render(null)})));
 `,resolveDir:process.cwd(),loader:'jsx'},
 bundle:true,write:false,define:{'import.meta.env.VITE_NEXTOS_CYCLE_CONFIRMATION_QA':JSON.stringify('false')},jsx:'automatic',alias:{'@':join(process.cwd(),'src')},
 plugins:[{name:'loopback-preview-gateway',setup(b){
  b.onResolve({filter:/^@\/services\/base44\/function-gateway$/},()=>({path:'preview',namespace:'qa-gateway'}));
  b.onLoad({filter:/^preview$/,namespace:'qa-gateway'},()=>({contents:`
  export async function invokeNextOSBackendFunction(name,body){
   if(name!=='nextosAuthorizedData')throw Error('Only native gateway is allowed');
   const r=await fetch('/api/v1/native/authorized-data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   const data=await r.json();
   if(!r.ok)throw Object.assign(Error('QA not confirmed'),{code:data.code});
   return data;
  }`}));
 }}]
});
const server=createServer({key:await readFile(join(dir,'key.pem')),cert:await readFile(join(dir,'cert.pem'))});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen({host:'127.0.0.1',port:0},resolve);});
const origin='https://127.0.0.1:'+server.address().port;
const native=createNativeOperationalHttp({origin,execute:accept});
server.on('request',(req,res)=>native(req,res,(request,response)=>{
 if(request.url==='/preview.js'){response.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});response.end(bundle.outputFiles[0].text);return;}
 if(!['/','/?off'].includes(request.url)) {response.writeHead(404);response.end();return;}
 response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
 response.end(html);
}));
let browser;
try{
 const cert=await readFile(join(dir,'cert.pem'));
 const {X509Certificate}=await import('node:crypto');
 const fingerprint=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
 const {chromium}=await import(pathToFileURL(playwrightEntry));
 browser=await chromium.launch({executablePath:chromiumPath,args:['--no-sandbox','--ignore-certificate-errors-spki-list='+fingerprint],env:{...process.env,TMPDIR:dir}});
 const context=await browser.newContext(process.env.NEXTOS_QA_MOBILE==='1'?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{});
 const session=async token=>context.addCookies([{name:'__Host-nextos_staff',value:token,url:origin+'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
 await session('a'.repeat(43));
 const page=await context.newPage();page.setDefaultTimeout(7000);
 await page.goto(origin+'/?off');await page.locator('#open').click();
 await page.getByRole('region',{name:'Dados registrados'}).getByText('21%').waitFor();
 assert.equal(await page.getByRole('button',{name:'Revisar recálculo'}).count(),0);
 await page.goto(origin);await page.locator('#open').click();
 const cycle=page.getByRole('region',{name:'Dados registrados'});
 await cycle.getByText('21%').waitFor();
 await page.getByRole('button',{name:'Revisar recálculo'}).click();
 await page.getByText('Progresso a salvar: 21% → 50%.').waitFor();
 await page.getByRole('button',{name:'Cancelar',exact:true}).click();
 assert.equal((await query('SELECT count(*) AS count FROM nextos_native.cycle_reconciliation_receipt',[],true)).rows[0].count,0);
 assert.equal(await page.getByRole('button',{name:'Confirmar e salvar'}).count(),0);
 await page.getByRole('button',{name:'Revisar recálculo'}).click();
 await page.getByText('Progresso a salvar: 21% → 50%.').waitFor();
 clockInstant='2027-01-03T03:00:00Z';
 await page.getByRole('button',{name:'Confirmar e salvar'}).click();
 await page.getByText('O ciclo ou contrato saiu da vigência. Nenhuma alteração foi gravada.').waitFor();
 assert.equal((await query('SELECT count(*) AS count FROM nextos_native.cycle_reconciliation_receipt',[],true)).rows[0].count,0);
 clockInstant='2026-12-18T12:00:00Z';
 await page.getByRole('button',{name:'Revisar recálculo'}).click();
 await page.getByText('Progresso a salvar: 21% → 50%.').waitFor();
 // Revision of a related task changes without changing its visible result.
 await query("UPDATE nextos_native.operational_record SET revision=revision+1 WHERE record_id='ta'",[]);
 await page.getByRole('button',{name:'Confirmar e salvar'}).click();
 await page.getByText('O ciclo mudou. Confira um novo recálculo antes de salvar.').waitFor();
 assert.equal((await query('SELECT count(*) AS count FROM nextos_native.cycle_reconciliation_receipt',[],true)).rows[0].count,0);
 await page.getByRole('button',{name:'Revisar recálculo'}).click();
 const [write]=await Promise.all([page.waitForResponse(r=>r.request().postDataJSON()?.operation==='save_cycle_reconciliation'),page.getByRole('button',{name:'Confirmar e salvar'}).click()]);
 assert.equal(write.status(),200,await write.text());await page.getByText('Recálculo salvo.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Fechar prévia'}).click();
 await page.reload();await page.locator('#open').click();await cycle.getByText('50%').waitFor();
 await page.getByRole('button',{name:'Fechar prévia'}).click();
 // Actual browser repeats the first transaction command after reload.
 const payload=write.request().postDataJSON();
 const command=async body=>page.evaluate(async body=>{
  const response=await fetch('/api/v1/native/authorized-data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,result:await response.json()};
 },body);
 const {confirmedPlan: removed,...unsigned}=payload;
 assert.match(removed,/^[a-f0-9]{64}$/);
 assert.equal((await command(unsigned)).status,400);
 assert.equal((await command({...payload,commandId:'changed-digest',confirmedPlan:'0'.repeat(64),expectedRevision:'2'})).result.code,'CYCLE_REVIEW_CHANGED');
 const replay=await command(payload);assert.equal(replay.status,200);assert.equal(replay.result.idempotentReplay,true);
 assert.equal((await command({...payload,commandId:'fresh-but-stale'})).status,409);
 await session('p'.repeat(43));
 assert.equal((await command({...payload,expectedRevision:'2',commandId:'production-denied'})).status,403);
 await session('a'.repeat(43));
 assert.equal((await command({...payload,empresaId:'B',commandId:'other-company-denied'})).status,403);
 const {rows}=await query("SELECT company_id,revision::text,payload->>'percentual_do_ciclo' AS pct,payload->>'status_do_ciclo' AS status FROM nextos_native.operational_record WHERE resource='CicloMensal' AND record_id='cy' ORDER BY company_id",[],true);
 assert.deepEqual(rows,[{company_id:'A',revision:'2',pct:'50',status:'planejamento'},{company_id:'B',revision:'1',pct:'21',status:'planejamento'}]);
 assert.equal((await query('SELECT count(*) AS count FROM nextos_native.cycle_reconciliation_receipt',[],true)).rows[0].count,1);
 // Feature rollback: pending and replayed writes close while the preview
 // and already committed custody receipt remain intact.
 const rollback=await query('QA OPERATOR DISABLE',[],'disable-nominal-gate');
 assert.deepEqual(rollback.rows,[{enabled:false}]);
 assert.equal((await command(payload)).status,403);
 assert.equal((await command({operation:'review_cycle_reconciliation',empresaId:'A',cycleId:'cy'})).status,403);
 await page.locator('#open').click();await cycle.getByText('50%').waitFor();
 assert.deepEqual((await query("SELECT company_id,revision::text,payload->>'percentual_do_ciclo' AS pct,payload->>'status_do_ciclo' AS status FROM nextos_native.operational_record WHERE resource='CicloMensal' AND record_id='cy' ORDER BY company_id",[],true)).rows,rows);
 assert.equal((await query('SELECT count(*) AS count FROM nextos_native.cycle_reconciliation_receipt',[],true)).rows[0].count,1);
 if(multiScope){
  const review=cycleId=>command({operation:'review_cycle_reconciliation',empresaId:'A',cycleId});
  // SQL gate is insufficient without explicit runtime nomination and vice versa.
  assert.equal((await review('cy3')).status,403);
  assert.equal((await review('cy2')).status,403);
  const enabled=await query('QA OPERATOR ENABLE SECOND',[],'enable-second-nominal-fixture-gate');
  assert.deepEqual(enabled.rows,[{enabled:true}]);
  const second=await review('cy2');
  assert.equal(second.status,200,JSON.stringify(second));
  assert.equal(second.result.toPercent,50);
  const secondCommand={...payload,cycleId:'cy2',expectedRevision:second.result.expectedRevision,commandId:'second-cycle-command'};
  assert.equal((await command(secondCommand)).result.code,'CYCLE_REVIEW_CHANGED');
  const saved=await command({...secondCommand,confirmedPlan:second.result.confirmedPlan});
  assert.equal(saved.status,200,JSON.stringify(saved));
  assert.equal((await command({...secondCommand,confirmedPlan:second.result.confirmedPlan})).result.idempotentReplay,true);
  assert.equal((await review('cy')).status,403);
  assert.deepEqual((await query("SELECT record_id,payload->>'percentual_do_ciclo' AS pct FROM nextos_native.operational_record WHERE company_id='A' AND resource='CicloMensal' ORDER BY record_id",[],true)).rows,
   [{record_id:'cy',pct:'50'},{record_id:'cy2',pct:'50'},{record_id:'cy3',pct:'21'}]);
  assert.deepEqual((await query("SELECT cycle_id FROM nextos_native.cycle_reconciliation_receipt WHERE company_id='A' ORDER BY cycle_id",[],true)).rows,
   [{cycle_id:'cy'},{cycle_id:'cy2'}]);
  console.log(JSON.stringify({pass:'CHROMIUM_PG16_TWO_CYCLE_NOMINATIONS_INDEPENDENT_DB_GATES_DIGESTS_RECEIPTS_OK'}));
 }
 console.log(JSON.stringify({pass:'CHROMIUM_PG16_CYCLE_21_TO_50_REOPEN_REPLAY_STALE_ROLE_TENANT_EXPIRY_ROLLBACK_OK'}));
}finally{await browser?.close();server.closeAllConnections();server.close();replies.return();process.stdin.pause();process.stdin.unref();}
