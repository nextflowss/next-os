// Only imported by the disposable PostgreSQL/HTTPS smoke test. Never mounted in production.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,X509Certificate} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const mime={js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',ico:'image/x-icon'};
const uiPaths=new Set(['/os/financeiro/receber','/os/financeiro/pagar','/os/financeiro/caixa','/os/financeiro/relatorios','/os/pecas','/os/clientes','/os/contratos','/os/projetos','/os/tarefas']);
// The original bundle is enabled ONLY in the QA server's local route wrapper.
export async function mountOriginalUiQa({origin,dist,next}){
 const expected=new URL(origin);
 assert.equal(expected.hostname,'localhost');assert.ok(expected.port);
 const dir=resolve(dist);
 const index=await readFile(join(dir,'index.html'));
 const files=new Map();
 for(const file of await readdir(join(dir,'assets'),{withFileTypes:true})){
  assert.ok(file.isFile()&&/^[A-Za-z0-9_.-]+$/.test(file.name));
  const type=mime[file.name.split('.').at(-1)];
  if(!type)throw Error('Unexpected original UI asset type');
  files.set('/nextos-ui/assets/'+file.name,[type,await readFile(join(dir,'assets',file.name))]);
 }
 assert.ok(files.size>1);
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; worker-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
 return async(req,res,other)=>{
  if(req.socket.encrypted&&req.headers.host===expected.host&&req.method==='GET'){
   const asset=uiPaths.has(req.url.split('?')[0])?['text/html',index]:files.get(req.url);
   if(asset){res.writeHead(200,{...headers,'Content-Type':asset[0]});res.end(asset[1]);return;}
  }
  return next(req,res,other);
 };
}
async function poll(fn,label,ms=20000){
 const until=Date.now()+ms;
 while(Date.now()<until){const value=await fn();if(value)return value;await pause(150);}
 throw Error('Chromium QA timed out: '+label);
}
export async function chromium({origin,cert,chrome,cookie,run}){
 const target=new URL(origin);assert.equal(target.hostname,'localhost');
 if(cookie!==undefined)assert.match(cookie,/^__Host-nextos_staff=[A-Za-z0-9_-]{43}$/);
 const profile=await mkdtemp(join(tmpdir(),'nextos-original-browser-'));
 const fingerprint=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
 const process=spawn(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--disable-extensions','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--ignore-certificate-errors-spki-list='+fingerprint,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 let ws;
 try{
  const port=await poll(async()=>{try{const p=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];return /^\d+$/.test(p)?p:false;}catch{return false;}},'devtools startup');
  const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const page=pages.find(p=>p.type==='page');assert.ok(page?.webSocketDebuggerUrl);
  const url=new URL(page.webSocketDebuggerUrl);
  assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,port);
  ws=new WebSocket(url);
  await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
  let sequence=0;
  const pending=new Map();
  function send(method,params={}){
   return new Promise((ok,fail)=>{
    const id=++sequence;
    const timer=setTimeout(()=>{pending.delete(id);fail(Error('CDP timeout: '+method));},20000);
    pending.set(id,{ok,fail,timer});ws.send(JSON.stringify({id,method,params}));
   });
  }
  ws.addEventListener('message',event=>{
   const v=JSON.parse(event.data);
   if(v.id&&pending.has(v.id)){
    const {ok,fail,timer}=pending.get(v.id);pending.delete(v.id);clearTimeout(timer);
    if(v.error)fail(Error('CDP command failed: '+v.error.code));else ok(v.result);
   }
   if(v.method==='Page.javascriptDialogOpening')void send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{});
  });
  const evaluate=async expression=>{
   const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
   if(result.exceptionDetails)throw Error('Original UI browser evaluation failed');
   return result.result.value;
  };
  await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
  await send('Network.setBlockedURLs',{urls:['http://*','https://*']});
  // Permit exactly the QA localhost origin via interception. Block all other
  // HTTP(S) requests instead of relying on browser DNS resolution.
  await send('Network.setBlockedURLs',{urls:[]});
  await send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
  ws.addEventListener('message',event=>{
   const v=JSON.parse(event.data);
   if(v.method==='Fetch.requestPaused'){
    const {requestId,request}=v.params;
    let allowed=false;try{allowed=new URL(request.url).origin===origin||request.url.startsWith('data:')||request.url.startsWith('blob:'+origin+'/');}catch{}
    void send(allowed?'Fetch.continueRequest':'Fetch.failRequest',allowed?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(()=>{});
   }
  });
  if(cookie!==undefined){
   const value=cookie.slice(cookie.indexOf('=')+1);
   const set=await send('Network.setCookie',{name:'__Host-nextos_staff',value,url:origin+'/',path:'/',secure:true,httpOnly:true,sameSite:'Strict'});
   assert.equal(set.success,true);
  }
  const viewport=async(w,h)=>send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<600});
  const wait=async(expression,label)=>poll(()=>evaluate(expression),label);
  const click=async expression=>{
   const clicked=await evaluate('(()=>{const e='+expression+';if(!e||e.disabled||!e.getClientRects().length)return false;e.click();return true;})()');
   assert.equal(clicked,true,'Expected visible enabled control');
  };
  const setField=async(expression,value)=>{
   const changed=await evaluate('(()=>{const e='+expression+';if(!e||e.disabled)return false;const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),"value").set;setter.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
   assert.equal(changed,true);
  };
  const byText=(text,root='document')=>'Array.from('+root+'.querySelectorAll("button")).find(e=>e.getClientRects().length&&e.textContent.trim()==='+JSON.stringify(text)+')';
  const query=(selector,root='document')=>root+'.querySelector('+JSON.stringify(selector)+')';
  await run({send,evaluate,viewport,wait,click,setField,byText,query});
 }finally{
  ws?.close();process.kill('SIGTERM');
  await Promise.race([new Promise(r=>process.once('exit',r)),pause(1000)]);
  await rm(profile,{recursive:true,force:true}).catch(()=>{});
 }
}
export async function checkOriginalFinanceInChromium({origin,cert,chrome,cookie}){
 await chromium({origin,cert,chrome,cookie,run:async({send,evaluate,viewport,wait,click,setField,byText,query})=>{
  await viewport(390,844);
  await send('Page.navigate',{url:origin+'/os/financeiro/receber'});
  const visible=selector=>'Array.from(document.querySelectorAll('+JSON.stringify(selector)+')).find(e=>e.getClientRects().length)';
  const a=visible('[aria-label="Selecionar UI Conta A"]'),b=visible('[aria-label="Selecionar UI Conta B"]');
  await wait('Boolean('+a+')','original financial page');
  await click(a);await click(b);await click(byText('Receber em lote'));
  const dialog=query('[role="dialog"][aria-label="Baixa em lote"]');
  await wait('Boolean('+dialog+')','original batch dialog');
  await setField(dialog+'.querySelector("select")','dinheiro');
  await setField(dialog+'.querySelector("input[type=number]")','50');
  await click(byText('+ Adicionar forma',dialog));
  await setField(dialog+'.querySelectorAll("select")[1]','pix');
  await setField(dialog+'.querySelectorAll("input[type=number]")[1]','250');
  await wait('Boolean('+byText('Confirmar baixa em lote',dialog)+')&&!'+byText('Confirmar baixa em lote',dialog)+'.disabled','batch allocation');
  // Two rapid clicks must still produce a single atomic batch.
  await evaluate('(()=>{const e='+byText('Confirmar baixa em lote',dialog)+';e.click();e.click();return true;})()');
  await wait('document.body.innerText.includes("Todas as baixas do lote foram confirmadas.")','confirmed original batch dialog');
  await click(byText('Concluir',dialog));
  await send('Page.reload',{ignoreCache:true});
  await wait('document.body?.innerText?.includes("Cobranças")&&!document.querySelector(".animate-spin")','reload after batch');
  assert.equal(await evaluate('Boolean('+a+')||Boolean('+b+')'),false);
  await viewport(1366,768);
  await send('Page.navigate',{url:origin+'/os/financeiro/pagar'});
  const pay=visible('[title="Dar baixa como pago"]');
  await wait('Boolean('+pay+')','original expenses page');
  await click(pay);
  const modal=query('.os-modal-panel');
  await wait('Boolean('+modal+')&&'+modal+'.innerText.includes("Registrar pagamento")','original settlement modal');
  await setField(modal+'.querySelector("input[type=number]")','50');
  await setField(modal+'.querySelector("select")','pix');
  await click(byText('Registrar pagamento parcial',modal));
  await wait(modal+'.textContent.includes("Parcial")&&Boolean('+byText('Estornar',modal)+')','individual payment persisted');
  const reverse=byText('Estornar',modal);
  await wait('Boolean('+reverse+')&&!'+reverse+'.disabled','reversal available after confirming payment');
  await click(reverse);
  await wait(modal+'.textContent.includes("Estornada")','original reversal persisted');
  await send('Page.reload',{ignoreCache:true});
  await wait('Boolean('+visible('[aria-label="Selecionar UI Despesa"]')+')','reopened account after reload');
  console.log('NEXTOS_ORIGINAL_FINANCE_CHROMIUM_OK');
 }});
}

export async function checkOriginalDeliveriesInChromium({origin,cert,chrome,cookie}){
 await chromium({origin,cert,chrome,cookie,run:async({send,evaluate,viewport,wait})=>{
  const bodyContains=text=>'Boolean(document.body?.innerText?.includes('+JSON.stringify(text)+'))';
  await viewport(390,844);
  await send('Page.navigate',{url:origin+'/os/pecas?ciclo=op-cycle&abrir=grupo'});
  await wait(bodyContains('QA Entrega de ciclo'),'cycle-only delivery on mobile');
  assert.equal(await evaluate(bodyContains('QA Entrega avulsa')),false);
  await send('Page.reload',{ignoreCache:true});
  await wait(bodyContains('QA Entrega de ciclo'),'cycle delivery after reload');
  await viewport(1366,768);
  await send('Page.navigate',{url:origin+'/os/pecas?mes=sem_ciclo&peca=ui-piece-standalone'});
  const standalone=`Array.from(document.querySelectorAll('[role="dialog"]')).some(dialog=>dialog.querySelector('h2')?.textContent.trim()==='QA Entrega avulsa'&&dialog.innerText.includes('Produção')&&dialog.innerText.includes('Sem referência confirmada de arquivo final.')&&!dialog.innerText.includes('Editar entregável')&&!dialog.querySelector('input,textarea,a[href^="http:"] ,a[href^="https:"]'))`;
  await wait(standalone,'standalone delivery on desktop').catch(async error=>{
   console.error('DELIVERIES_SYNTHETIC_UI_DIAGNOSTIC',await evaluate('document.body?.innerText?.slice(-1600)'));
   throw error;
  });
  assert.equal(await evaluate(bodyContains('QA Entrega de outro tenant')),false);
  await send('Page.reload',{ignoreCache:true});
  await wait(standalone,'standalone delivery after reload');
  console.log('NEXTOS_ORIGINAL_CYCLE_AND_STANDALONE_CHROMIUM_OK');
 }});
}

export async function checkOriginalPieceMetadataInChromium({origin,cert,chrome,cookie,pieceName,initial,updated,projectId}){
 await chromium({origin,cert,chrome,cookie,run:async({send,viewport,wait,click,setField,byText})=>{
  const dialog=`document.querySelector('[role="dialog"]')`;
  const field=selector=>'('+dialog+'?.querySelector('+JSON.stringify(selector)+'))';
  const route=origin+'/os/pecas?mes=sem_ciclo&projeto='+encodeURIComponent(projectId);
  const open=byText('Editar tema e legenda');
  const bundle='document.querySelector("button.os-delivery-bundle")';
  const openBundle=async()=>{
   await wait('document.querySelectorAll("button.os-delivery-bundle").length===1','single synthetic project bundle');
   await click(bundle);
   await wait('document.body?.innerText.includes('+JSON.stringify(pieceName)+')&&Boolean('+open+')','eligible project deliverable');
  };

  await viewport(1366,768);
  await send('Page.navigate',{url:route});
  await openBundle();
  await click(open);
  await wait(field('input')+'?.value==='+JSON.stringify(initial.title),'signed editor initial value');
  await setField(field('input'),updated.title);
  await setField(field('textarea'),updated.caption);
  const save=byText('Salvar tema e legenda',dialog);
  await wait('Boolean('+save+')&&!('+save+').disabled','confirmed input changes');
  await click(save);
  await wait('!('+dialog+')','server-confirmed save');
  await viewport(390,844);
  await send('Page.reload',{ignoreCache:true});
  await openBundle();
  await click(open);
  await wait(field('input')+'?.value==='+JSON.stringify(updated.title)+'&&'+field('textarea')+'?.value==='+JSON.stringify(updated.caption),'canonical values reopened after reload');
  console.log('NEXTOS_ORIGINAL_PIECE_METADATA_CHROMIUM_PG16_OK');
 }});
}

export async function checkOriginalOperationalReadsInChromium({origin,cert,chrome,cookie}){
 await chromium({origin,cert,chrome,cookie,run:async({send,evaluate,viewport,wait})=>{
  const contains=text=>'Boolean(document.body?.innerText?.includes('+JSON.stringify(text)+'))';
  const value=text=>'Array.from(document.querySelectorAll("input,textarea")).some(e=>e.value==='+JSON.stringify(text)+'&&e.getClientRects().length)';
  const cases=[
   ['/os/clientes','UI CRM Cliente',390,false],
   ['/os/contratos','UI Contrato Ativo',1366,false],
   ['/os/projetos','UI Projeto Ativo',1366,false],
   ['/os/tarefas?tarefa=ui-task-check','UI Tarefa Operacional',390,true],
   ['/os/tarefas?view=agenda&agenda=ui-agenda-check','UI Agenda Reuniao',1366,true]
  ];
  for(const [path,title,width,form] of cases){
   await viewport(width,width===390?844:768);
   await send('Page.navigate',{url:origin+path});
   const found=form?value(title):contains(title);
   await wait(found,'original operational record '+title).catch(async error=>{
    console.error('OPERATIONAL_SYNTHETIC_UI_DIAGNOSTIC',path,await evaluate('document.body?.innerText?.slice(-1200)'));
    throw error;
   });
   assert.equal(await evaluate(contains('UI Outro Tenant')+'||'+value('UI Outro Tenant')),false);
   await send('Page.reload',{ignoreCache:true});
   await wait(found,'reload original operational record '+title);
  }
  console.log('NEXTOS_ORIGINAL_CRM_CONTRACT_PROJECT_TASK_AGENDA_CHROMIUM_OK');
 }});
}

// The shared chromium runner restricts traffic to the disposable HTTPS origin.
export async function checkOriginalProjectTaskLinkInChromium({origin,cert,chrome,cookie,projectId,clientId,otherProjectId,closedProjectId,assigneeName,titles}){
 await chromium({origin,cert,chrome,cookie,run:async({send,evaluate,viewport,wait,click,setField,byText})=>{
  const button='document.querySelector(\'button[aria-label="Nova tarefa"]\')';
  const modal='document.querySelector(".os-modal-panel")';
  const field=(label,tag)=>`Array.from((${modal})?.querySelectorAll('label')||[]).find(e=>e.querySelector('span')?.textContent.trim()===${JSON.stringify(label)})?.querySelector(${JSON.stringify(tag)})`;
  const contexts=[['Projeto One-Demand',projectId],['Ciclo / período',''],['Cliente',clientId]];
  const projectUrl=id=>origin+'/os/tarefas?projeto='+encodeURIComponent(id);
  const navigate=async id=>{
   const url=projectUrl(id);
   await send('Page.navigate',{url});
   await wait(`location.href===${JSON.stringify(url)}&&document.readyState==="complete"`,'project task view');
  };
  for(const [index,width] of [390,1366].entries()){
   await viewport(width,width===390?844:768);
   await navigate(projectId);
   await wait(`(${button})?.disabled===false`,'task create waits for project and client');
   await click(button);
   for(const [label,value] of contexts){
    const select=field(label,'select');
    await wait(`(${select})?.value===${JSON.stringify(value)}&&(${select})?.disabled===true`,'locked '+label);
   }
   await setField(field('Título *','input'),titles[index]);
   await setField(field('Prazo *','input'),'2026-12-30');
   const assignee=`Array.from((${modal})?.querySelectorAll('button')||[]).find(e=>Array.from(e.querySelectorAll('p')).some(p=>p.textContent.trim()===${JSON.stringify(assigneeName)}))`;
   await wait(`Boolean(${assignee})`,'responsible directory actor');
   await click(assignee);
   const save=byText('Salvar tarefa',`(${modal})`);
   await wait(`(${save})?.disabled===false`,'linked task draft ready to save');
   await click(save);
   const contains=`document.body?.innerText?.includes(${JSON.stringify(titles[index])})`;
   await wait(`!(${modal})&&Boolean(${contains})`,'task confirmed in project filter');
   await send('Page.reload',{ignoreCache:true});
   await wait(`Boolean(${contains})`,'linked task persists in same project after reload');
  }
  for(const unexpected of [otherProjectId,closedProjectId]){
   await navigate(unexpected);
   await wait(`(${button})?.disabled===true&&document.body?.innerText?.includes('Não foi possível confirmar um projeto ativo e seu cliente nesta empresa')`,'closed or out-of-tenant project must not offer creation');
   assert.equal(await evaluate(`Boolean(${modal})`),false);
  }
 }});
}

export async function checkOriginalInternalAgendaInChromium({origin,cert,chrome,cookie,projectName,title,day}){
 await chromium({origin,cert,chrome,cookie,run:async({send,viewport,wait,click,setField,byText})=>{
  const url=origin+'/os/tarefas?view=agenda';
  const create=byText('Novo compromisso interno');
  await viewport(390,844);
  await send('Page.navigate',{url});
  await wait(`document.readyState==="complete"&&document.body?.innerText?.includes('Agenda da semana')&&Boolean(${create})`,'signed internal Agenda capability');
  await click(create);
  const form='document.querySelector(".os-modal-overlay")';
  const field=(label,type)=>`Array.from((${form})?.querySelectorAll('label')||[]).find(e=>e.firstChild?.textContent?.trim()===${JSON.stringify(label)})?.querySelector(${JSON.stringify(type)})`;
  await wait(`(${form})?.innerText?.includes(${JSON.stringify(projectName)})`,'verified project present');
  await setField(field('Título','input'),title);
  await setField(field('Data','input[type=date]'),day);
  const submit=byText('Salvar compromisso',`(${form})`);
  await wait(`(${submit})?.disabled===false`,'internal agenda ready');
  await click(submit);
  const present=`document.body?.innerText?.includes(${JSON.stringify(title)})`;
  await wait(`!(${form})&&Boolean(${present})`,'confirmed internal event in the agenda');
  await viewport(1366,768);
  await send('Page.reload',{ignoreCache:true});
  await wait(`document.body?.innerText?.includes('Agenda da semana')&&Boolean(${present})`,'internal event survives reload on desktop');
 }});
}

export async function checkOriginalProjectCompletionInChromium({origin,cert,chrome,cookie,projectId,concurrentUpdate,verifyRejected}){
 await chromium({origin,cert,chrome,cookie,run:async({send,evaluate,viewport,wait,click,setField})=>{
  const url=origin+'/os/projetos?projeto='+encodeURIComponent(projectId);
  const card=`Array.from(document.querySelectorAll('article')).find(e=>e.textContent.includes('Projeto concorrente QA'))`;
  const modal=`document.querySelector('.os-modal-panel')`;
  const button=`Array.from((${modal})?.querySelectorAll('button')||[]).find(e=>e.textContent.trim()==='Salvar projeto')`;
  const input=`Array.from((${modal})?.querySelectorAll('input[type=number]')||[]).find(e=>e.closest('label')?.textContent.includes('Custo interno'))`;
  const select=`Array.from((${modal})?.querySelectorAll('select')||[]).find(e=>e.closest('label')?.textContent.includes('Status'))`;
  async function open(cost){
   await wait(`Boolean(${card})`,'project card').catch(async error=>{
    console.error('PROJECT_SYNTHETIC_UI_DIAGNOSTIC',await evaluate('document.body?.innerText?.slice(-1200)'));
    throw error;
   });
   await click(card);
   await wait(`(${input})?.value===${JSON.stringify(cost)}&&(${button})?.disabled===false`,'project modal with expected cost and enabled save');
  }
  async function complete(){
   await setField(select,'concluido');
   await click(button);
  }
  await viewport(390,844);
  await send('Page.navigate',{url});
  await open('0');
  await concurrentUpdate();
  await complete();
  await wait(`document.body.textContent.includes('O projeto mudou. Abra novamente')`,'stale project conflict');
  await verifyRejected();
  await send('Page.reload',{ignoreCache:true});
  await open('178.25');
  await complete();
  await wait(`!(${modal})&&Boolean((${card})?.textContent.includes('Concluído'))`,'confirmed project completion');
  await send('Page.reload',{ignoreCache:true});
  await wait(`Boolean((${card})?.textContent.includes('Concluído'))`,'completed project persisted after reload');
 }});
}

export async function checkNativePortalInChromium({origin,cert,chrome,link,pin,identifier,fixture,setReleased}){
 for(const width of [390,1280])await chromium({origin,cert,chrome,run:async({send,evaluate,viewport,wait,click,setField,byText})=>{
  const byIdentifier=width===1280;
  const path=byIdentifier?'/portal':'/acompanhar/'+link;
  await viewport(width,byIdentifier?900:844);
  const input='document.querySelector("input[type=password]")';
  const file=`document.querySelector('a[download][href*="client.pdf"]')`;
  await send('Page.navigate',{url:origin+path});
  await wait(`Boolean(${input})`,'native portal login');
  assert.equal(await evaluate('Boolean(document.querySelector(".client-portal-login-card"))'),true);
  assert.equal(await evaluate('document.querySelector("img[alt=Next]").complete&&document.querySelector("img[alt=Next]").naturalWidth>0'),true);
  assert.equal(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true);
  assert.equal(await evaluate(`Boolean(${file})`),false);
  if(byIdentifier)await setField('document.querySelector("input[autocomplete=username]")',identifier);
  await setField(input,pin);
  await click(byText('Entrar'));
  await wait(`Boolean(${file})`,'authorized client attachment');
  assert.equal(await evaluate('localStorage.length===0&&sessionStorage.length===0&&document.cookie===""'),true);
  let portal=(await send('Network.getCookies',{urls:[origin]})).cookies.find(c=>c.name==='__Host-nextos_portal_pilot');
  assert.ok(portal?.httpOnly&&portal.secure&&portal.sameSite==='Strict');
  await send('Page.reload',{ignoreCache:true});
  await wait(`Boolean(${file})`,'cookie restores approved file on reload');
  assert.equal(await evaluate(`fetch((${file}).href,{cache:'no-store'}).then(r=>r.text())`),fixture);
  assert.equal(await evaluate(`fetch('/pilot/portal/production.pdf').then(r=>r.status)`),404);
  assert.equal(await evaluate(`fetch('/pilot/portal/client.pdf?link=unrelated-fixture').then(r=>r.status)`),403);
  await setReleased(false);
  try {
   await send('Page.reload',{ignoreCache:true});
   await wait('document.body?.textContent?.includes("Nenhum roteiro do cliente liberado")','unapproved file not shown');
   assert.equal(await evaluate(`Boolean(${file})`),false);
   const scopedPath=byIdentifier?'/pilot/portal/client.pdf':'/pilot/portal/client.pdf?link='+link;
   assert.equal(await evaluate(`fetch(${JSON.stringify(scopedPath)}).then(r=>r.status)`),403);
  }finally{await setReleased(true);}
  await click(byText('Sair deste navegador'));
  await wait(`Boolean(${input})`,'logout returns to original visual login');
  portal=(await send('Network.getCookies',{urls:[origin]})).cookies.find(c=>c.name==='__Host-nextos_portal_pilot');
  assert.equal(portal,undefined);
  await send('Page.reload',{ignoreCache:true});
  await wait(`Boolean(${input})&&!(${file})`,'logged out on reload');
 }});
 console.log('NEXTOS_NATIVE_PORTAL_ORIGINAL_LOGIN_COOKIE_CHROMIUM_PG16_OK');
}
