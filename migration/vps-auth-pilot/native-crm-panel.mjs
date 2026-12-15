import {clientEditFields} from './native-crm-editor.mjs';
export const crmPanelRoutes=new Set(['/os/clientes','/os/clientes.css','/os/clientes.js']);
const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>CRM | Next OS</title><link rel="stylesheet" href="/os/clientes.css"><script src="/os/clientes.js" type="module"></script>
</head><body><main><header><strong>NEXT OS</strong><nav><a href="/os/projetos">Projetos</a><button id="sair" type="button">Sair</button></nav></header>
<h1>CRM</h1><p>Consulta e edição de clientes existentes no candidato independente.</p>
<label for="empresa">Empresa</label><select id="empresa" disabled></select>
<p id="estado" role="status" aria-live="polite">Carregando empresas...</p>
<ul id="clientes" aria-label="Clientes da empresa"></ul><button id="mais" type="button" hidden>Carregar mais</button>
<button id="retry" type="button" hidden>Tentar novamente</button>
<!-- EDITOR --><noscript>Ative o JavaScript para consultar os clientes.</noscript></main></body></html>`;
const form=`<section id="editor" hidden><h2>Editar cliente</h2><p id="edit-status" role="status" aria-live="polite"></p>
<form id="edit-form" autocomplete="off"><div id="fields"></div><button type="submit" id="save">Salvar alterações</button>
<button type="button" id="cancel">Cancelar</button></form></section>`;
const css=`*{box-sizing:border-box}body{margin:0;padding:max(1rem,env(safe-area-inset-top)) max(1rem,env(safe-area-inset-right)) max(1rem,env(safe-area-inset-bottom)) max(1rem,env(safe-area-inset-left));background:#08090c;color:#eef0f5;font:1rem/1.55 system-ui}main{max-width:56rem;margin:auto}header,nav{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap}header{border-bottom:1px solid #4b4c56;padding-bottom:.75rem}header strong,a{color:#f7a6e8}h1{font-size:clamp(1.8rem,6vw,2.8rem)}p{color:#d5d5df}label{display:block;font-weight:600}button,select,input,textarea{min-height:44px;border:1px solid #838590;border-radius:.55rem;background:#171821;color:inherit;padding:.5rem .8rem;font:inherit;max-width:100%}button{cursor:pointer}select,input:not([type=checkbox]),textarea{width:100%;margin-top:.35rem}button:focus-visible,a:focus-visible,select:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #80eaff;outline-offset:2px}ul{padding:0;list-style:none}li{display:flex;align-items:center;justify-content:space-between;gap:.5rem 1rem;flex-wrap:wrap;overflow-wrap:anywhere;padding:.9rem 1rem;margin-bottom:.5rem;background:#171821;border:1px solid #4b4c56;border-radius:.65rem}#editor{margin-top:2rem;border-top:1px solid #4b4c56}#fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:1rem;margin-bottom:1rem}[hidden]{display:none!important}`;
const script=`const q=id=>document.getElementById(id), picker=q('empresa'), list=q('clientes'), status=q('estado'), more=q('mais'), retry=q('retry'), editor=q('editor');
const fields=${JSON.stringify(clientEditFields)};
const names={tipo_pessoa:'Tipo de pessoa',nome:'Nome',razao_social:'Razão social',nome_fantasia:'Nome fantasia',representante_legal_nome:'Representante legal',cpf:'CPF',cnpj:'CNPJ',cep:'CEP',rua:'Rua',numero:'Número',complemento:'Complemento',bairro:'Bairro',cidade:'Cidade',estado:'Estado',email:'E-mail',telefone_whatsapp:'Telefone / WhatsApp',instagram:'Instagram',site:'Site',faturamento_mensal:'Faturamento mensal',investe_em_marketing:'Investe em marketing',status:'Status',origem:'Origem',origem_detalhada:'Origem detalhada',observacoes:'Observações',duplicidade_sinalizada:'Possível duplicidade'};
const labels={lead:'Lead',ativo:'Ativo',pausado:'Pausado',encerrado:'Encerrado'};
const options={tipo_pessoa:['pf','pj'],status:Object.keys(labels)};
let generation=0,controller,cursor=null,workspaces=[],failed=null,editing=null,saving=false,suspended=false;
async function call(path,opts={}){const r=await fetch(path,{credentials:'same-origin',cache:'no-store',redirect:'error',...opts});return {status:r.status,data:await r.json().catch(()=>null)};}
function closeEditor(){editing=null;if(editor){editor.hidden=true;q('fields').replaceChildren();q('edit-status').textContent='';}}
function reset(){controller?.abort();controller=new AbortController();cursor=null;list.replaceChildren();more.hidden=true;retry.hidden=true;closeEditor();return ++generation;}
function message(text,action){status.textContent=text;failed=action;retry.hidden=!action;}
async function loadCompanies(){
 const run=reset();picker.disabled=true;picker.replaceChildren();message('Carregando empresas...');
 try{const r=await call('/api/v1/staff/workspaces',{signal:controller.signal});
  if(run!==generation)return;
  if(r.status===403){location.replace('/entrar');return;}
  if(r.status!==200||!Array.isArray(r.data?.workspaces))throw Error();
  workspaces=r.data.workspaces;
  for(const item of workspaces){const opt=document.createElement('option');opt.value=item.companyId;opt.textContent=item.companyId;picker.append(opt);}
  if(!workspaces.length){message('Nenhuma empresa habilitada.');return;}
  picker.disabled=false;void selectCompany();
 }catch{if(run===generation)message('Não foi possível consultar empresas.',loadCompanies);}
}
async function selectCompany(){const run=reset();return page(run,picker.value,null);}
async function page(run,company,after){
 more.hidden=true;message('Carregando clientes...');
 try{const params=new URLSearchParams({company});if(after)params.set('after',after);
  const r=await call('/api/v1/staff/clients?'+params,{signal:controller.signal});
  if(run!==generation||picker.value!==company)return;
  if(r.status===403){reset();message('Teu perfil não tem acesso ao CRM nesta empresa.');return;}
  if(r.status!==200||r.data?.companyId!==company||!Array.isArray(r.data.records))throw Error();
  const role=workspaces.find(w=>w.companyId===company)?.role;
  for(const row of r.data.records){
   const li=document.createElement('li'),name=document.createElement('strong'),state=document.createElement('span');
   name.textContent=row.name;state.textContent=(row.type==='pj'?'PJ':'PF')+' · '+(labels[row.status]??'Status indisponível');li.append(name,state);
   if(editor&&['admin','commercial'].includes(role)){const button=document.createElement('button');button.type='button';button.textContent='Editar';button.addEventListener('click',()=>void openEditor(run,company,row.id));li.append(button);}
   list.append(li);
  }
  cursor=r.data.next;more.hidden=!cursor;message(list.childElementCount?list.childElementCount+' cliente(s) carregado(s).':'Nenhum cliente nesta empresa.');return true;
 }catch{if(run===generation&&picker.value===company)message('Não foi possível consultar clientes.',()=>page(run,company,after));}
}
async function openEditor(run,company,id){
 if(saving||!editor||run!==generation)return;
 closeEditor();editor.hidden=false;q('edit-status').textContent='Carregando cadastro...';
 const marker={run,company,id};editing=marker;q('save').disabled=true;
 try{const r=await call('/api/v1/staff/client?'+new URLSearchParams({company,id}),{signal:controller.signal});
  if(editing!==marker||run!==generation)return;
  if(r.status===403){q('edit-status').textContent='Edição não autorizada ou ainda não habilitada.';return;}
  if(r.status!==200||r.data?.clientId!==id||typeof r.data.revision!=='string'||!r.data.data)throw Error();
  marker.revision=r.data.revision;marker.baseline={};marker.controls={};
  for(const key of fields){
   const label=document.createElement('label'),control=document.createElement(options[key]?'select':key==='observacoes'?'textarea':'input');
   control.id='crm-'+key;label.htmlFor=control.id;label.textContent=names[key]??key;
   if(options[key])for(const value of options[key]){const opt=document.createElement('option');opt.value=value;opt.textContent=labels[value]??value;control.append(opt);}
   else if(key==='duplicidade_sinalizada')control.type='checkbox';else if(key==='email')control.type='email';else if(key!=='observacoes')control.type='text';
   if(key==='duplicidade_sinalizada'){control.checked=r.data.data[key]===true;marker.baseline[key]=control.checked;}
   else{control.value=typeof r.data.data[key]==='string'?r.data.data[key]:'';marker.baseline[key]=control.value;control.maxLength=key==='observacoes'?8000:key==='nome'?200:key==='email'?254:1000;}
   marker.controls[key]=control;label.append(control);q('fields').append(label);
  }
  q('save').disabled=false;q('edit-status').textContent='Cadastro carregado.';
 }catch{if(editing===marker)q('edit-status').textContent='Não foi possível abrir o cadastro. Cancele e tente novamente.';}
}
if(editor){
 q('cancel').addEventListener('click',()=>{if(!saving)closeEditor();});
 q('edit-form').addEventListener('submit',async event=>{
  event.preventDefault();if(saving||!editing?.revision)return;
  const item=editing,patch={};
  for(const key of fields){const c=item.controls[key],value=key==='duplicidade_sinalizada'?c.checked:c.value;if(value!==item.baseline[key])patch[key]=value;}
  if(!Object.keys(patch).length){q('edit-status').textContent='Nenhuma alteração.';return;}
  const intent=JSON.stringify(patch);
  if(item.intent!==intent){item.intent=intent;item.commandId=crypto.randomUUID();}
  saving=true;picker.disabled=true;q('save').disabled=true;q('cancel').disabled=true;q('sair').disabled=true;
  for(const control of Object.values(item.controls))control.disabled=true;
  q('edit-status').textContent='Salvando...';
  try{const r=await call('/api/v1/staff/client/edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({companyId:item.company,clientId:item.id,revision:item.revision,commandId:item.commandId,patch})});
   if(editing!==item||item.run!==generation)return;
   if(r.status===200&&typeof r.data?.revision==='string'){closeEditor();const refreshed=await selectCompany();if(refreshed===true)message('Alteração confirmada. Lista atualizada.');else if(!suspended)status.textContent='Alteração confirmada; '+status.textContent;}
   else if(r.status===409){q('edit-status').textContent='O cadastro ou a versão mudou. Cancele e reabra para conferir.';}
   else if(r.status===422){q('edit-status').textContent='Complete os documentos, endereço e contato obrigatórios para ativação.';}
   else q('edit-status').textContent=r.status===403?'Edição não autorizada.':'Não foi possível confirmar a gravação. Tente novamente.';
  }catch{if(editing===item)q('edit-status').textContent='Gravação não confirmada. Tente novamente com as mesmas alterações.';}
  finally{saving=false;q('sair').disabled=false;picker.disabled=false;q('cancel').disabled=false;if(editing===item){q('save').disabled=false;for(const control of Object.values(item.controls))control.disabled=false;}}
 });
}
picker.addEventListener('change',()=>{if(!saving)void selectCompany();});
more.addEventListener('click',()=>{if(saving)return;const after=cursor;cursor=null;if(after)void page(generation,picker.value,after);});
retry.addEventListener('click',()=>{const action=failed;failed=null;retry.hidden=true;if(action&&!saving)void action();});
q('sair').addEventListener('click',async()=>{if(saving)return;reset();picker.disabled=true;try{const r=await call('/pilot/staff/logout',{method:'POST'});if(r.status===200)location.replace('/entrar');else message('Saída não confirmada. Tente novamente.');}catch{message('Saída não confirmada. Tente novamente.');}});
window.addEventListener('pagehide',()=>{suspended=true;reset();});window.addEventListener('pageshow',()=>{if(suspended){suspended=false;void loadCompanies();}});
void loadCompanies();`;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
export function createCrmPanel({origin,readWorkspaces,editorEnabled=false}){
 const u=new URL(origin);
 if(u.protocol!=='https:'||u.origin!==origin||typeof readWorkspaces!=='function')throw TypeError('HTTPS and workspace reader required');
 const assets=new Map([['/os/clientes',['text/html',html.replace('<!-- EDITOR -->',editorEnabled?form:'')]],['/os/clientes.css',['text/css',css]],['/os/clientes.js',['text/javascript',script]]]);
 return async(req,res)=>{
  const finish=(status,extra={},data)=>{res.writeHead(status,{...headers,...extra});res.end(req.method==='HEAD'?undefined:data);};
  if(!req.socket.encrypted||req.headers.host!==u.host)return finish(403);
  if(!['GET','HEAD'].includes(req.method))return finish(405,{Allow:'GET, HEAD'});
  if(!assets.has(req.url))return finish(404);
  try{if(req.url==='/os/clientes'&&await readWorkspaces(req.headers.cookie)===null)return finish(303,{Location:'/entrar'});
   const [type,data]=assets.get(req.url);return finish(200,{'Content-Type':type+'; charset=utf-8'},data);
  }catch{return finish(503);}
 };
}
