import {createHash} from 'node:crypto';

export const privateProofPage='/auth/private-proof';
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
