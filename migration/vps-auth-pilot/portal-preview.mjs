export const previewHTML = `<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Portal do Cliente | Next OS</title>
<link rel="stylesheet" href="/pilot/portal/preview.css">
<main><small>Next OS · Ambiente de teste</small><h1>Portal do Cliente</h1>
<p id="status" role="status" aria-live="polite">Verificando acesso…</p>
<form id="login" hidden>
<label for="pin">PIN de acesso</label>
<input id="pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off">
<button>Entrar</button>
</form>
<section id="files" aria-label="Arquivos do cliente" hidden><h2>Teu roteiro</h2>
<a id="file" download>Baixar roteiro do cliente</a>
<button id="leave" type="button">Sair deste navegador</button></section>
<script type="module" src="/pilot/portal/preview.js"></script>
</main></html>`;
export const previewCSS = `*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:#eef2f8;color:#15213a;font:16px/1.45 system-ui;padding:1rem}main{margin:clamp(1.5rem,8vw,5rem) auto;max-width:30rem;padding:clamp(1.2rem,5vw,2.5rem);background:white;border-radius:1.2rem}h1{margin:.4rem 0}label{display:block;font-weight:650}input,button,a{font:inherit;border-radius:.55rem;min-height:44px}input{display:block;padding:.5rem;margin:.4rem 0 1rem;width:100%;border:1px solid #55627c}button,a{padding:.65rem .9rem;background:#173b87;color:white;border:0;cursor:pointer;text-decoration:none;display:inline-block;margin:.2rem 0}a:focus-visible,input:focus-visible,button:focus-visible{outline:3px solid #005dcc;outline-offset:3px}#leave{display:block;margin-top:1rem;background:#46536a}`;
export const previewJS = `
const link=location.pathname.startsWith('/acompanhar/')?location.pathname.slice(12):new URL(location.href).searchParams.get('link');
const form=document.querySelector('#login'),status=document.querySelector('#status'),files=document.querySelector('#files');
const pin=document.querySelector('#pin'),button=form.querySelector('button');
const qs=new URLSearchParams({link:link??''});
const cycleQs=new URLSearchParams();
for(const c of new URL(location.href).searchParams.getAll('c')){qs.append('c',c);cycleQs.append('c',c);}
function present(active,message){
  form.hidden=active;files.hidden=!active;status.textContent=message;
  if(!active)pin.focus();
}
if(!/^[A-Za-z0-9_-]{1,120}$/.test(link??'')){
  status.textContent='Esse link de teste não está disponível.';
}else{
  document.querySelector('#file').href='/pilot/portal/client.pdf?'+qs;
  try{
    const state=await fetch('/pilot/portal/access?'+qs,{cache:'no-store'});
    present(state.ok,state.ok?'Acesso confirmado.':'Digite o PIN de 4 números.');
  }catch{present(false,'Sem conexão. Tente novamente.');}
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(button.disabled)return;
    button.disabled=true;
    try{
      const result=await fetch('/pilot/portal/pin?'+cycleQs,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({link,pin:pin.value})});
      present(result.ok,result.ok?'Acesso confirmado.':'PIN não aceito ou acesso indisponível.');
    }catch{present(false,'Sem conexão. Tente novamente.');}
    finally{pin.value='';button.disabled=false;}
  });
  document.querySelector('#leave').addEventListener('click',async event=>{
    event.currentTarget.disabled=true;
    try{
      const result=await fetch('/pilot/portal/leave',{method:'POST'});
      if(!result.ok)throw Error();
      present(false,'Sessão encerrada neste navegador.');
    }catch{status.textContent='Não foi possível sair. Tente novamente.';}
    finally{document.querySelector('#leave').disabled=false;}
  });
}
`;
