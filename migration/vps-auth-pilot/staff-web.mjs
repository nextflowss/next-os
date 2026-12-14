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
<p>Validação de acesso. Os módulos do aplicativo ainda não estão ligados a esta sessão.</p>
<form id="empresa" method="post" action="/entrar">
<label for="codigo">Código da empresa</label><input id="codigo" autocomplete="off" required maxlength="120">
<button>Verificar acesso</button></form>
<button id="sair" type="button">Sair</button></section>
</main></body></html>`;
const css=`*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08090c;color:#eef0f5;font:1rem/1.5 system-ui;padding:1rem}main{width:min(100%,31rem);padding:clamp(1rem,5vw,2rem);border:1px solid #43444e;border-radius:1.25rem;background:#15161e}.brand{color:#f7a6e8;letter-spacing:.16em;font-weight:800}h1{font-size:clamp(1.55rem,5vw,2.2rem)}p{color:#d0d1dc}label,input,button{display:block}input,button{width:100%;min-height:44px;border-radius:.55rem;font:inherit}input{background:#0b0c12;color:#fff;border:1px solid #848595;margin:.3rem 0 1rem;padding:.6rem}button{border:0;background:#f4b8ea;color:#1a0718;font-weight:700;margin:.7rem 0;padding:.7rem}button:disabled{opacity:.65}:focus-visible{outline:3px solid #80eaff;outline-offset:2px}#mensagem{min-height:1.5em}`;
const js=`const q=id=>document.getElementById(id);
const form=q('acesso'), session=q('sessao'), company=q('empresa'), msg=q('mensagem');
const status=message=>{msg.textContent=message;};
let busy=false;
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
      status('Sessão iniciada. Confere o acesso à tua empresa.');q('codigo').focus();
    }else{
      status(r.code===401?'E-mail ou senha inválidos.':r.code===429?'Muitas tentativas. Aguarda e tenta novamente.':'Não foi possível entrar agora.');
      q('senha').focus();
    }
  });
});
company.addEventListener('submit',event=>{
  event.preventDefault();
  void action(async()=>{
    const code=q('codigo').value.trim();
    if(!/^[A-Za-z0-9_-]{1,120}$/.test(code)){status('Confere o código da empresa.');return;}
    const r=await call('/pilot/staff/access?company='+encodeURIComponent(code));
    const roles={admin:'Administrador',commercial:'Comercial',finance:'Financeiro',operations:'Operações'};
    const role=Object.hasOwn(roles,r.data?.role)?roles[r.data.role]:null;
    status(r.code===200&&r.data?.companyId===code&&role?'Acesso confirmado: '+role+'.':r.code===403?'Sessão expirada ou sem acesso a esta empresa.':'Não foi possível verificar o acesso.');
  });
});
q('sair').addEventListener('click',()=>void action(async()=>{
  const r=await call('/pilot/staff/logout',{method:'POST'});
  if(r.code!==200){status('Não consegui confirmar a saída. Tenta novamente.');return;}
  q('codigo').value='';session.hidden=true;form.hidden=false;status('Sessão encerrada.');q('email').focus();
}));`;
const assets=new Map([['/entrar',['text/html',html]],['/entrar/estilo.css',['text/css',css]],['/entrar/sessao.js',['text/javascript',js]]]);
export function createStaffWeb({origin,runtime}) {
  const expected=new URL(origin);
  if(expected.protocol!=='https:'||expected.origin!==origin||typeof runtime!=='function')throw new TypeError('Runtime HTTPS obrigatório');
  return (req,res)=>runtime(req,res,(request,response)=>{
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
    response.end(request.method==='HEAD'?undefined:asset[1]);
  });
}
