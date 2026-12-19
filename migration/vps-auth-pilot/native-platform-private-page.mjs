import {createHash} from 'node:crypto';
export const platformPrivatePage='/auth/platform/verify';
export const platformPrivateStart='/auth/platform/start/google';
const script=`(() => {
 const status=document.getElementById('platform-status');
 const button=document.getElementById('platform-verify');
 button.addEventListener('click',async()=>{
  if(button.disabled)return;
  button.disabled=true;
  status.textContent='Abrindo o Google…';
  try{
   const response=await fetch('${platformPrivateStart}',{method:'POST',credentials:'same-origin',
    referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'});
   if(!response.ok)throw Error('invalid start');
   const {authorizeUrl}=await response.json();
   const url=new URL(authorizeUrl),params=url.searchParams;
   if(url.origin!=='https://accounts.google.com'||url.pathname!=='/o/oauth2/v2/auth'||
    url.username||url.password||url.hash||
    params.getAll('redirect_uri').length!==1||params.get('redirect_uri')!==location.origin+'/auth/callback/google'||
    params.getAll('state').length!==1||!/^platform[.][A-Za-z0-9_-]{43}$/.test(params.get('state'))||
    params.getAll('scope').length!==1||params.get('scope')!=='openid')throw Error('invalid Google destination');
   location.assign(url.href);
  }catch{
   status.textContent='A janela de autorização não está ativa. Confira com o operador antes de tentar novamente.';
   button.disabled=false;
  }
 });
})();`;
const integrity=createHash('sha256').update(script).digest('base64');
export function showReviewedPlatformPrivatePage(res){
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; script-src 'sha256-"+integrity+"'"});
 res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
  '<title>Ativação protegida de superadministrador | Next OS</title><main><h1>Ativação protegida de superadministrador</h1>'+
  '<p>Use a mesma conta Google que confirmou na etapa anterior. Aguarde o aviso de que a autorização está ativa antes de continuar.</p>'+
  '<button id="platform-verify" type="button">Continuar com Google</button><p id="platform-status" role="status"></p>'+
  '<noscript>Ative o JavaScript para continuar.</noscript></main><script>'+script+'</script></html>');
}
