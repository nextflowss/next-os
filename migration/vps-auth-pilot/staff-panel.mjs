// Independent, read-only Projects and Deliveries slice. Not the full React back office.
export const panelRoutes = new Set(['/os','/os/projetos','/os/projetos.css','/os/projetos.js']);
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Projetos | Next OS</title><link rel="stylesheet" href="/os/projetos.css">
<script src="/os/projetos.js" type="module"></script></head><body><main>
<header><strong>NEXT OS</strong><!-- CRM_NAV --><button type="button" id="sair">Sair</button></header>
<h1>Projetos</h1><p>Consulta de projetos ativos. A edição e os outros módulos ainda não estão disponíveis nesta versão.</p>
<label for="empresa">Empresa</label><select id="empresa" disabled></select>
<p id="estado" role="status" aria-live="polite">Carregando empresas…</p>
<ul id="projetos" aria-label="Projetos da empresa"></ul>
<button id="recarregar" type="button" hidden>Tentar novamente</button>
<button id="mais" type="button" hidden>Carregar mais</button>
<!-- DELIVERIES_PANEL -->
<noscript>Ative o JavaScript para consultar os projetos.</noscript></main></body></html>`;
const deliveriesPanel = `<section id="entregaveis" hidden aria-labelledby="entrega-titulo">
<h2 id="entrega-titulo" tabindex="-1">Entregáveis</h2>
<label for="entrega-filtro">Filtrar entregáveis</label>
<select id="entrega-filtro"><option value="pendentes">Pendentes</option><option value="hoje">Hoje</option><option value="atrasados">Atrasados</option></select>
<p id="entrega-estado" role="status" aria-live="polite"></p><ul id="entrega-lista" aria-label="Entregáveis do projeto"></ul>
<button id="entrega-mais" type="button" hidden>Mais entregáveis</button>
<button id="entrega-tentar" type="button" hidden>Tentar carregar entregáveis</button>
</section>`;
const css = `*{box-sizing:border-box}body{margin:0;padding:max(1rem,env(safe-area-inset-top)) max(1rem,env(safe-area-inset-right)) max(1rem,env(safe-area-inset-bottom)) max(1rem,env(safe-area-inset-left));background:#08090c;color:#eef0f5;font:1rem/1.55 system-ui}main{max-width:56rem;margin:auto}header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #4b4c56;padding-bottom:.75rem}header strong{letter-spacing:.14em;color:#f7a6e8}header a{color:#f7a6e8}h1{font-size:clamp(1.8rem,6vw,2.8rem);margin-bottom:.25em}p{color:#d5d5df}label{display:block;font-weight:600}button,select{min-height:44px;border:1px solid #838590;border-radius:.55rem;background:#171821;color:inherit;padding:.5rem .8rem;font:inherit;max-width:100%}button{cursor:pointer}select{width:min(100%,26rem);margin-top:.35rem}button:focus-visible,select:focus-visible{outline:3px solid #80eaff;outline-offset:2px}ul{padding:0;list-style:none}li{display:flex;justify-content:space-between;gap:.5rem 1rem;flex-wrap:wrap;overflow-wrap:anywhere;padding:.9rem 1rem;margin-bottom:.5rem;background:#171821;border:1px solid #4b4c56;border-radius:.65rem}li span{color:#d5d5df}#entregaveis{border-top:1px solid #4b4c56;margin-top:1.5rem;padding-top:.75rem}#entrega-titulo{overflow-wrap:anywhere}li button{flex:none}[hidden]{display:none!important}`;
const script = `const q=id=>document.getElementById(id);
const picker=q('empresa'), list=q('projetos'), status=q('estado'), more=q('mais'), retry=q('recarregar'), exit=q('sair');
const roles={admin:'Administrador',commercial:'Comercial',finance:'Financeiro',operations:'Operações'};
const labels={planejamento:'Planejamento',agendado:'Agendado',em_andamento:'Em andamento',aprovacao:'Em aprovação',concluido:'Concluído',cancelado:'Cancelado'};
let generation=0, controller, workspaces=[], cursor=null, failed, signingOut=false, suspended=false;
async function call(path,opts){
 const r=await fetch(path,{credentials:'same-origin',cache:'no-store',redirect:'error',...opts});
 return {status:r.status,data:await r.json().catch(()=>null)};
}
const deliveryPanel=q('entregaveis');
const deliveryLabels={briefing:'Briefing',roteiro:'Roteiro',producao:'Produção',revisao_interna:'Revisão interna',aguardando_aprovacao:'Aguardando aprovação',aprovado:'Aprovado'};
let deliveryController, deliveryGeneration=0, deliveryProject, deliveryCursor, deliveryRetry;
function resetDeliveries() {
 deliveryController?.abort();deliveryGeneration++;deliveryProject=null;deliveryCursor=null;deliveryRetry=null;
 if(!deliveryPanel)return;
 deliveryPanel.hidden=true;q('entrega-lista').replaceChildren();q('entrega-estado').textContent='';
 q('entrega-mais').hidden=true;q('entrega-tentar').hidden=true;
}
function selectDeliveryProject(company,id,title){
 if(!deliveryPanel||signingOut||picker.value!==company)return;
 resetDeliveries();
 deliveryProject={company,id};
 q('entrega-filtro').value='pendentes';
 q('entrega-titulo').textContent='Entregáveis: '+title;
 deliveryPanel.hidden=false;q('entrega-titulo').focus();
 void reloadDeliveries();
}
function reloadDeliveries(){
 if(!deliveryProject||signingOut)return;
 deliveryController?.abort();deliveryController=new AbortController();
 deliveryCursor=null;deliveryRetry=null;q('entrega-lista').replaceChildren();
 return loadDeliveries(++deliveryGeneration,null);
}
async function loadDeliveries(run,after){
 const current=deliveryProject,view=q('entrega-filtro').value;
 if(!current||current.company!==picker.value)return;
 q('entrega-mais').hidden=true;q('entrega-tentar').hidden=true;
 q('entrega-estado').textContent='Carregando entregáveis…';
 const stillCurrent=()=>run===deliveryGeneration&&deliveryProject===current&&picker.value===current.company&&q('entrega-filtro').value===view;
 try{
  const params=new URLSearchParams({company:current.company,project:current.id,view});
  if(after)params.set('after',after);
  const r=await call('/api/v1/staff/deliveries?'+params,{signal:deliveryController.signal});
  if(!stillCurrent())return;
  if(r.status===403){
   q('entrega-lista').replaceChildren();q('entrega-estado').textContent='Sem acesso aos entregáveis deste projeto ou sessão expirada.';return;
  }
  if(r.status!==200||r.data?.companyId!==current.company||r.data?.projectId!==current.id||r.data?.view!==view||!Array.isArray(r.data.records))throw Error();
  for(const row of r.data.records){
   const item=document.createElement('li'), title=document.createElement('strong'), label=document.createElement('span');
   title.textContent=row.title;
   const due=typeof row.dueOn==='string'&&/^\\d{4}-\\d{2}-\\d{2}$/.test(row.dueOn)?row.dueOn.split('-').reverse().join('/'):'Sem prazo';
   label.textContent=(Object.hasOwn(deliveryLabels,row.status)?deliveryLabels[row.status]:'Status indisponível')+' · '+due;
   item.append(title,label);q('entrega-lista').append(item);
  }
  deliveryCursor=r.data.next;q('entrega-mais').hidden=!deliveryCursor;
  const count=q('entrega-lista').childElementCount;
  q('entrega-estado').textContent=count?count+' entregável(is) carregado(s).':'Nenhum entregável neste filtro.';
 }catch{
  if(!stillCurrent())return;
  q('entrega-estado').textContent='Não foi possível carregar os entregáveis.';
  deliveryRetry=()=>loadDeliveries(run,after);q('entrega-tentar').hidden=false;
 }
}
if(deliveryPanel){
 q('entrega-filtro').addEventListener('change',reloadDeliveries);
 q('entrega-mais').addEventListener('click',()=>{const next=deliveryCursor;deliveryCursor=null;if(next&&!signingOut)void loadDeliveries(deliveryGeneration,next);});
 q('entrega-tentar').addEventListener('click',()=>{const again=deliveryRetry;deliveryRetry=null;if(again&&!signingOut)void again();});
}
function reset(){
 resetDeliveries();controller?.abort();controller=new AbortController();cursor=null;list.replaceChildren();more.hidden=true;retry.hidden=true;
 return ++generation;
}
function explain(text,action){
 status.textContent=text;failed=action;retry.hidden=!action;
}
async function loadCompanies(){
 const run=reset();picker.disabled=true;picker.replaceChildren();explain('Carregando empresas…');
 try{
  const r=await call('/api/v1/staff/workspaces',{signal:controller.signal});
  if(run!==generation)return;
  if(r.status===403){location.replace('/entrar');return;}
  if(r.status!==200||!Array.isArray(r.data?.workspaces))throw Error();
  workspaces=r.data.workspaces;
  for(const {companyId,role} of workspaces){
   const opt=document.createElement('option');opt.value=companyId;opt.textContent=companyId+' · '+(Object.hasOwn(roles,role)?roles[role]:'');picker.append(opt);
  }
  if(!workspaces.length){explain('Teu usuário não tem empresas habilitadas.');return;}
  picker.disabled=false;void selectCompany();
 }catch{if(run===generation)explain('Não foi possível carregar as empresas.',loadCompanies);}
}
async function selectCompany(){
 const run=reset(), company=picker.value;
 if(!workspaces.find(w=>w.companyId===company)?.projectsRead){explain('Teu perfil não tem acesso a Projetos nesta empresa.');return;}
 await page(run,company,null);
}
async function page(run,company,after){
 more.hidden=true;explain('Carregando projetos…');
 try{
  const params=new URLSearchParams({company});
  if(after)params.set('after',after);
  const r=await call('/api/v1/staff/projects?'+params,{signal:controller.signal});
  if(run!==generation||company!==picker.value)return;
  if(r.status===403){reset();explain('Sessão expirada ou acesso a Projetos revogado.',loadCompanies);return;}
  if(r.status!==200||r.data?.companyId!==company||!Array.isArray(r.data.records))throw Error();
  for(const row of r.data.records){
   const item=document.createElement('li'), title=document.createElement('strong'), label=document.createElement('span');
   title.textContent=row.title;label.textContent=Object.hasOwn(labels,row.status)?labels[row.status]:'Status indisponível';
   item.append(title,label);
   if(deliveryPanel){
    const action=document.createElement('button');action.type='button';action.textContent='Entregáveis';
    action.setAttribute('aria-label','Entregáveis: '+row.title);
    action.addEventListener('click',()=>selectDeliveryProject(company,row.id,row.title));
    item.append(action);
   }
   list.append(item);
  }
  cursor=r.data.next;more.hidden=!cursor;
  explain(list.childElementCount ? list.childElementCount+' projeto(s) carregado(s).' : 'Nenhum projeto ativo nesta empresa.');
 }catch{if(run===generation&&company===picker.value)explain('Não foi possível carregar os projetos.',()=>page(run,company,after));}
}
picker.addEventListener('change',selectCompany);
retry.addEventListener('click',()=>{const run=failed;failed=null;retry.hidden=true;if(run&&!signingOut)void run();});
more.addEventListener('click',()=>{const after=cursor;cursor=null;if(after&&!signingOut)void page(generation,picker.value,after);});
exit.addEventListener('click',async()=>{
 if(signingOut)return;
 signingOut=true;exit.disabled=true;picker.disabled=true;reset();explain('Encerrando sessão…');
 try{const r=await call('/pilot/staff/logout',{method:'POST'});if(r.status!==200)throw Error();location.replace('/entrar');}
 catch{explain('Não foi possível confirmar a saída. Tenta sair novamente.');signingOut=false;exit.disabled=false;}
});
window.addEventListener('pagehide',()=>{suspended=true;reset();});
window.addEventListener('pageshow',()=>{if(suspended){suspended=false;void loadCompanies();}});
void loadCompanies();`;
const assets = new Map([
 ['/os/projetos',['text/html',html]],['/os/projetos.css',['text/css',css]],['/os/projetos.js',['text/javascript',script]],
]);
const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
export function createStaffPanel({origin,readWorkspaces,crmEnabled=false,deliveriesEnabled=false}){
 const expected=new URL(origin);
 if(expected.protocol!=='https:'||expected.origin!==origin||typeof readWorkspaces!=='function')throw TypeError('HTTPS and workspace reader required');
 return async (req,res)=>{
  const path=String(req.url??'').split('?')[0];
  const finish=(status,extra={},body)=>{res.writeHead(status,{...headers,...extra});res.end(req.method==='HEAD'?undefined:body);};
  if(!req.socket.encrypted||req.headers.host!==expected.host)return finish(403);
  if(!['GET','HEAD'].includes(req.method))return finish(405,{Allow:'GET, HEAD'});
  if(req.url!==path||!panelRoutes.has(path))return finish(404);
  try{
   if(path==='/os'||path==='/os/projetos'){
    if(await readWorkspaces(req.headers.cookie)===null)return finish(303,{Location:'/entrar'});
    if(path==='/os')return finish(303,{Location:'/os/projetos'});
   }
   const [mime,body]=assets.get(path);
   return finish(200,{'Content-Type':mime+'; charset=utf-8'},path==='/os/projetos'?body.replace('<!-- CRM_NAV -->',crmEnabled?'<a href="/os/clientes">CRM</a>':'').replace('<!-- DELIVERIES_PANEL -->',deliveriesEnabled?deliveriesPanel:''):body);
  }catch{return finish(503,{'Content-Type':'text/plain; charset=utf-8'},'Não foi possível confirmar a sessão do Next OS.');}
 };
}
