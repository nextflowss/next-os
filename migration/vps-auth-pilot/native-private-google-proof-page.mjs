import {createHash} from 'node:crypto';

export const privateProofPage='/auth/private-proof';
export const privateProofPair='/auth/private-proof/pair';
export const privateProofStart='/auth/private-proof/start/google';

// Fixed, hashed script. It posts no identity, query, receipt or credential;
// the verified private channel stays in the browser's HttpOnly session.
const browserScript=`(() => {
 const button=document.getElementById('verify-google');
 const status=document.getElementById('proof-status');
 button.addEventListener('click',async()=>{
  if(button.disabled)return;
  button.disabled=true;
  status.textContent='Abrindo o Google…';
  try{
   const response=await fetch('${privateProofStart}',{method:'POST',credentials:'same-origin',
    referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'});
   if(!response.ok)throw Error('start rejected');
   const {authorizeUrl}=await response.json();
   const target=new URL(authorizeUrl);
   const parameters=target.searchParams;
   if(target.origin!=='https://accounts.google.com'||target.pathname!=='/o/oauth2/v2/auth'||
    target.username||target.password||target.hash||
    parameters.getAll('redirect_uri').length!==1||parameters.get('redirect_uri')!==location.origin+'/auth/callback/google'||
    parameters.getAll('state').length!==1||!/^proof[.][A-Za-z0-9_-]{43}$/.test(parameters.get('state'))||
    parameters.getAll('scope').length!==1||parameters.get('scope')!=='openid')throw Error('unexpected provider destination');
   location.assign(target.href);
  }catch{
   status.textContent='Não foi possível iniciar. Reabra a sessão privada antes de tentar novamente.';
   button.disabled=false;
  }
 });
})();`;
const scriptHash=createHash('sha256').update(browserScript).digest('base64');
export function showPrivateGoogleProofPage(res){
 res.writeHead(200,{
  'Cache-Control':'private, no-store','Content-Type':'text/html; charset=utf-8',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; script-src 'sha256-"+scriptHash+"'",
 });
 res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Confirmar identidade Google | Next OS</title>'+
  '<main><h1>Confirme sua identidade Google</h1><p>Esta etapa confirma apenas sua identidade. Não ativa o perfil nem libera acesso ao painel.</p>'+
  '<button id="verify-google" type="button">Confirmar com Google</button><p id="proof-status" role="status"></p>'+
  '<noscript>Ative o JavaScript para iniciar a confirmação.</noscript></main><script>'+browserScript+'</script></html>');
}

// This UI exists only in the standalone identity-proof listener. The code
// has no DOM name (no default form serialization), URL, clipboard, or store.
const pairingScript=`(() => {
 const form=document.getElementById('pair-form');
 const input=document.getElementById('pair-code');
 const button=document.getElementById('pair-submit');
 const status=document.getElementById('pair-status');
 form.addEventListener('submit',async(event)=>{
  event.preventDefault();
  if(button.disabled)return;
  let code=input.value;
  input.value='';
  if(!/^[A-Za-z0-9_-]{43}$/.test(code)){
   status.textContent='Use o código privado recebido para esta confirmação.';
   return;
  }
  button.disabled=true;
  status.textContent='Validando o código privado…';
  try{
   const options={method:'POST',mode:'same-origin',credentials:'same-origin',
    referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({pairingCode:code})};
   code='';
   const response=await fetch('${privateProofPair}',options);
   if(response.status!==200||response.redirected)throw Error('pairing rejected');
   const result=await response.json();
   if(!result||Object.keys(result).length!==1||result.confirmationPath!=='${privateProofPage}')
    throw Error('unexpected destination');
   location.replace('${privateProofPage}');
   return;
  }catch{
   status.textContent='Não foi possível confirmar este código. Confira se ele ainda é válido.';
   button.disabled=false;
  }
 });
})();`;
const pairingScriptHash=createHash('sha256').update(pairingScript).digest('base64');
export function showPrivateGoogleProofPairPage(res){
 res.writeHead(200,{
  'Cache-Control':'private, no-store','Content-Type':'text/html; charset=utf-8',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; script-src 'sha256-"+pairingScriptHash+"'",
 });
 res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Código privado | Next OS</title>'+
  '<main><h1>Confirmação privada do Next OS</h1><p>Use o código que você recebeu pelo canal autorizado. Esta etapa não ativa o seu perfil.</p>'+
  '<form id="pair-form" method="post" autocomplete="off"><label for="pair-code">Código privado</label> '+
  '<input id="pair-code" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" minlength="43" maxlength="43" required> '+
  '<button id="pair-submit" type="submit">Continuar</button></form><p id="pair-status" role="status"></p>'+
  '<noscript>Ative o JavaScript nesta página privada para usar o código.</noscript></main><script>'+pairingScript+'</script></html>');
}
