// Isolated login candidate. The main React app and its Base44 session are untouched.
// Mount alongside createStaffRuntime in the same TLS server, never as a proxy bypass.
const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Entrar | Next OS</title>
<link rel="stylesheet" href="/entrar/estilo.css"><script src="/entrar/sessao.js" defer></script>
</head><body><main><p class="brand">NEXT OS</p><h1>Entrar no Next OS</h1>
<p>Use o e-mail e a senha autorizados pela tua empresa.</p>
<p id="mensagem" role="status" aria-live="polite"></p>
<noscript>Ative o JavaScript para entrar com segurança.</noscript>
<form id="acesso" method="post" action="/entrar" hidden>
<label for="email">E-mail</label><input id="email" type="email" required maxlength="254" autocomplete="username">
<label for="senha">Senha</label><input id="senha" type="password" required maxlength="256" autocomplete="current-password">
<button>Entrar</button></form>
<section id="sessao" hidden><h2>Sessão da equipe</h2>
<!-- PANEL_LINK -->
<form id="empresa" method="post" action="/entrar">
<!-- WORKSPACE_INPUT -->
<button>Verificar acesso</button></form><!-- PROJECTS -->
<button id="sair" type="button">Sair</button></section>
</main></body></html>`;
const workspaceInput='<label for="codigo">Empresa</label><select id="codigo" required data-workspaces="true"></select>';
const manualWorkspaceInput='<label for="codigo">Código da empresa</label><input id="codigo" autocomplete="off" required maxlength="120">';
const projectPanel=`<section id="projetos" hidden><h2>Projetos da empresa</h2><p id="projetos-status" role="status"></p>
<ul id="projetos-lista" aria-label="Projetos"></ul><button id="projetos-mais" type="button" hidden>Mais projetos</button></section>`;
const css=`*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08090c;color:#eef0f5;font:1rem/1.5 system-ui;padding:1rem}main{width:min(100%,31rem);padding:clamp(1rem,5vw,2rem);border:1px solid #43444e;border-radius:1.25rem;background:#15161e}.brand{color:#f7a6e8;letter-spacing:.16em;font-weight:800}h1{font-size:clamp(1.55rem,5vw,2.2rem)}p{color:#d0d1dc}label,input,select,button{display:block}input,select,button{width:100%;min-height:44px;border-radius:.55rem;font:inherit}input,select{background:#0b0c12;color:#fff;border:1px solid #848595;margin:.3rem 0 1rem;padding:.6rem}button{border:0;background:#f4b8ea;color:#1a0718;font-weight:700;margin:.7rem 0;padding:.7rem}a{color:#f7a6e8}button:disabled{opacity:.65}:focus-visible{outline:3px solid #80eaff;outline-offset:2px}#mensagem{min-height:1.5em}`;
const js=`const q=id=>document.getElementById(id);
const form=q('acesso'), session=q('sessao'), company=q('empresa'), msg=q('mensagem');
const status=message=>{msg.textContent=message;};
const projects=q('projetos'), workspaceSelect=q('codigo').dataset?.workspaces==='true';
async function loadWorkspaces(){
  if(!workspaceSelect)return null;
  const picker=q('codigo');picker.textContent='';picker.value='';
  const result=await call('/api/v1/staff/workspaces');
  if(result.code!==200||!Array.isArray(result.data?.workspaces))return 'Não foi possível listar tuas empresas.';
  const label={admin:'Administrador',commercial:'Comercial',finance:'Financeiro',operations:'Operações'};
  for(const item of result.data.workspaces){
    if(typeof item?.companyId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(item.companyId)||!Object.hasOwn(label,item.role))continue;
    const option=document.createElement('option');option.value=item.companyId;option.textContent=item.companyId+' · '+label[item.role];picker.append(option);
  }
  return result.data.workspaces.length===0?'Teu usuário não tem uma empresa habilitada.':null;
}
let busy=false, projectCompany='', nextProject=null;
function resetProjects(){
  if(!projects)return;
  projects.hidden=true;projectCompany='';nextProject=null;
  q('projetos-lista').textContent='';q('projetos-status').textContent='';q('projetos-mais').hidden=true;
}
async function showProjects(code,after){
  if(!projects)return;
  const r=await call('/api/v1/staff/projects?company='+encodeURIComponent(code)+(after?'&after='+encodeURIComponent(after):''));
  if(q('codigo').value.trim()!==code)return;
  projects.hidden=false;
  if(r.code!==200||r.data?.companyId!==code||!Array.isArray(r.data.records)){
    resetProjects();projects.hidden=false;
    q('projetos-status').textContent=r.code===403?'Teu perfil não tem permissão para ver projetos.':'Não foi possível consultar os projetos.';
    return;
  }
  if(!after)q('projetos-lista').textContent='';
  const labels={planejamento:'Planejamento',agendado:'Agendado',em_andamento:'Em andamento',aprovacao:'Em aprovação',concluido:'Concluído',cancelado:'Cancelado'};
  for(const row of r.data.records){
    const item=document.createElement('li');item.textContent=row.title+' · '+(Object.hasOwn(labels,row.status)?labels[row.status]:'Status indisponível');
    q('projetos-lista').append(item);
  }
  projectCompany=code;nextProject=r.data.next??null;
  q('projetos-status').textContent=!after&&!r.data.records.length?'Nenhum projeto nessa empresa.':'';
  q('projetos-mais').hidden=!nextProject;
}
if(projects)q('projetos-mais').addEventListener('click',()=>void action(async()=>{
  if(projectCompany&&nextProject&&q('codigo').value.trim()===projectCompany)await showProjects(projectCompany,nextProject);
}));
q('codigo').addEventListener('input',resetProjects);
async function call(path, options={}){
  const response=await fetch(path, {...options,credentials:'same-origin',cache:'no-store',redirect:'error'});
  return {code:response.status,data:await response.json().catch(()=>null)};
}
async function action(fn){
  if(busy)return;
  busy=true;const controls=[...document.querySelectorAll('button')];
  for(const el of controls)el.disabled=true;
  try{await fn();}catch{status('Não foi possível conectar. Confere a conexão e tenta de novo.');}
  finally{busy=false;for(const el of controls)el.disabled=false;}
}
form.hidden=false;
form.addEventListener('submit',event=>{
  event.preventDefault();
  void action(async()=>{
    const email=q('email').value.trim(), password=q('senha').value;
    q('senha').value='';
    const r=await call('/pilot/staff/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
    if(r.code===200&&r.data?.authenticated===true){
      q('email').value='';form.hidden=true;session.hidden=false;
      status('Sessão iniciada. Confere o acesso à tua empresa.');
      const workspaceIssue=await loadWorkspaces();
      if(workspaceIssue)status(workspaceIssue);
      q('codigo').focus();
    }else{
      status(r.code===401?'E-mail ou senha inválidos.':r.code===429?'Muitas tentativas. Aguarda e tenta novamente.':'Não foi possível entrar agora.');
      q('senha').focus();
    }
  });
});
company.addEventListener('submit',event=>{
  event.preventDefault();
  void action(async()=>{
    resetProjects();
    const code=q('codigo').value.trim();
    if(!/^[A-Za-z0-9_-]{1,120}$/.test(code)){status('Confere o código da empresa.');return;}
    const r=await call('/pilot/staff/access?company='+encodeURIComponent(code));
    const roles={admin:'Administrador',commercial:'Comercial',finance:'Financeiro',operations:'Operações'};
    const role=Object.hasOwn(roles,r.data?.role)?roles[r.data.role]:null;
    const allowed=r.code===200&&r.data?.companyId===code&&role;
    if(q('codigo').value.trim()!==code)return;
    status(allowed?'Acesso confirmado: '+role+'.':r.code===403?'Sessão expirada ou sem acesso a esta empresa.':'Não foi possível verificar o acesso.');
    if(allowed)await showProjects(code,null);
  });
});
q('sair').addEventListener('click',()=>void action(async()=>{
  const r=await call('/pilot/staff/logout',{method:'POST'});
  if(r.code!==200){status('Não consegui confirmar a saída. Tenta novamente.');return;}
  resetProjects();if(workspaceSelect)q('codigo').textContent='';q('codigo').value='';session.hidden=true;form.hidden=false;status('Sessão encerrada.');q('email').focus();
}));`;
const assets=new Map([['/entrar',['text/html',html]],['/entrar/estilo.css',['text/css',css]],['/entrar/sessao.js',['text/javascript',js]]]);
export function createStaffWeb({origin,runtime,staffProjects,staffWorkspaces,panelEnabled=false}) {
  const expected=new URL(origin);
  if(expected.protocol!=='https:'||expected.origin!==origin||typeof runtime!=='function')throw new TypeError('Runtime HTTPS obrigatório');
  const staticAsset=(request,response)=>{
    const asset=assets.get(request.url);
    if(!asset){response.writeHead(404,{'Cache-Control':'no-store'});response.end();return;}
    if(!request.socket.encrypted||request.headers.host!==expected.host){
      response.writeHead(403,{'Cache-Control':'no-store'});response.end();return;
    }
    if(!['GET','HEAD'].includes(request.method)){
      response.writeHead(405,{Allow:'GET, HEAD','Cache-Control':'no-store'});response.end();return;
    }
    response.writeHead(200,{
      'Content-Type':asset[0]+'; charset=utf-8','Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    });
    const content=request.url==='/entrar'?asset[1].replace('<!-- PANEL_LINK -->',panelEnabled?'<p><a href="/os">Abrir painel de Projetos</a></p>':'<p>Validação de acesso. Os módulos do aplicativo ainda não estão ligados a esta sessão.</p>').replace('<!-- PROJECTS -->',staffProjects?projectPanel:'').replace('<!-- WORKSPACE_INPUT -->',staffWorkspaces?workspaceInput:manualWorkspaceInput):asset[1];
    response.end(request.method==='HEAD'?undefined:content);
  };
  const projects=(req,res)=>staffProjects?staffProjects(req,res,staticAsset):staticAsset(req,res);
  const workspaces=(req,res)=>staffWorkspaces?staffWorkspaces(req,res,projects):projects(req,res);
  return (req,res)=>runtime(req,res,workspaces);
}
