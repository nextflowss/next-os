import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {privateProofPage,privateProofPair,privateProofStart,showPrivateGoogleProofPage,showPrivateGoogleProofPairPage} from './native-private-google-proof-page.mjs';
import {platformPrivatePage,platformPrivateStart,showReviewedPlatformPrivatePage} from './native-platform-private-page.mjs';
const known=new Set(['google','microsoft','apple']);
const shape=/^[A-Za-z0-9_-]{43}$/;
const hash=v=>createHash('sha256').update(v).digest('hex');
const random=()=>randomBytes(32).toString('base64url');
const flowCookie='__Host-nextos_oauth',staffCookie='__Host-nextos_staff';
const flowAttrs='Path=/; Secure; HttpOnly; SameSite=None';
const staffAttrs='Path=/; Secure; HttpOnly; SameSite=Strict';
const clearFlow=flowCookie+'=; '+flowAttrs+'; Max-Age=0';
const startEnrollment='/auth/first-access/google';
const startCheckout='/auth/checkout/google';
const startPrincipal=platformPrivateStart;
const privateProofCookie='__Host-nextos_private_proof';
const proofCookieAttrs='Path=/; Secure; HttpOnly; SameSite=Lax';
const privateProofState=/^proof\.[A-Za-z0-9_-]{43}$/;
const principalState=/^platform\.[A-Za-z0-9_-]{43}$/;
const principalTtlSeconds=900;
const recurringPrincipalTtlSeconds=7200;
const stateDigest=(raw,principal,privateRef=null,platformRef=null,nominalBinding=null)=>hash(nominalBinding!==null?
 'nextos-google-nominal-proof-v1\0'+nominalBinding+'\0'+raw:platformRef!==null?'nextos-platform-private-v1\0'+platformRef+'\0'+raw:privateRef!==null?'nextos-private-proof-v1\0'+privateRef+'\0'+raw:principal?'nextos-platform-oidc-v1\0'+raw:raw);
export const socialRoutes=new Set(['/auth/providers',startEnrollment,startCheckout,startPrincipal,platformPrivatePage,privateProofStart,privateProofPage,privateProofPair,...Array.from(known).flatMap(p=>['/auth/start/'+p,'/auth/callback/'+p])]);
// Case normalization only; never rewrite dots, plus tags, aliases or domains.
const normalizedNominalAddress=value=>typeof value==='string'&&value.length<=254&&value===value.trim()&&
 /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(value)?value.toLowerCase():null;
const equalAddress=(a,b)=>timingSafeEqual(Buffer.from(hash(a),'hex'),Buffer.from(hash(b),'hex'));
function readCookie(req,name){
 const all=String(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));
 if(all.length!==1)return null;
 const value=all[0].slice(name.length+1);return shape.test(value)?value:null;
}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
function reply(res,status,payload,extra={}){
 res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8',...extra});
 res.end(JSON.stringify(payload));
}
const handoffScript="location.replace('/os/');";
const handoffStyle='html{background:#fafafa;color-scheme:light dark}@media(prefers-color-scheme:dark){html{background:#050505}}';
const cspHash=text=>"'sha256-"+createHash('sha256').update(text).digest('base64')+"'";
function finish(res,success,sessionCookie){
 const cookies=[clearFlow];if(sessionCookie)cookies.push(sessionCookie);
 // Commit a same-origin document before using the Strict cookie. The bridge
 // renders no user-facing success message and does not keep the callback in history.
 const extra=success?{'Content-Security-Policy':headers['Content-Security-Policy']+
  '; script-src '+cspHash(handoffScript)+'; style-src '+cspHash(handoffStyle)}:{};
 res.writeHead(success?200:401,{...headers,...extra,'Content-Type':'text/html; charset=utf-8','Set-Cookie':cookies});
 res.end(success?'<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Next OS</title>'+
  '<style>'+handoffStyle+'</style><noscript><meta http-equiv="refresh" content="0;url=/os/"></noscript></head>'+
  '<body><script>'+handoffScript+'</script></body></html>':
  '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Next OS</title><p>Não foi possível entrar. <a href="/entrar">Voltar ao login</a>.</p></html>');
}
async function paramsFor(req,url,provider){
 if(provider!=='apple'){
  if(req.method!=='GET')throw Error('Invalid callback method');
  return url.searchParams;
 }
 if(req.method!=='POST'||url.search||String(req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/x-www-form-urlencoded')throw Error('Invalid callback method');
 const max=12288;if(Number(req.headers['content-length'])>max)throw Error('Callback too large');
 const parts=[];let size=0;
 for await(const part of req.iterator({destroyOnReturn:false})){size+=part.length;if(size>max)throw Error('Callback too large');parts.push(part);}
 return new URLSearchParams(Buffer.concat(parts).toString('utf8'));
}
function field(params,name,optional=false){
 const values=params.getAll(name);
 if(values.length!==1){if(optional&&!values.length)return null;throw Error('Invalid callback parameter');}
 if(!values[0]||values[0].length>4096||/[\x00-\x1f\x7f]/.test(values[0]))throw Error('Invalid callback parameter');
 return values[0];
}
async function readEnrollmentBody(req){
 if(String(req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/json'||Number(req.headers['content-length'])>512)throw Error('Invalid invitation');
 let size=0;const parts=[];
 for await(const part of req.iterator({destroyOnReturn:false})){size+=part.length;if(size>512)throw Error('Invalid invitation');parts.push(part);}
 return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
async function parseEnrollment(req){
 const data=await readEnrollmentBody(req);
 const m=typeof data?.invitation==='string'&&/^([A-Za-z0-9_-]{1,120})\.([A-Za-z0-9_-]{43})$/.exec(data.invitation);
 if(!m||Object.keys(data).length!==1)throw Error('Invalid invitation');
 return {company:m[1],hash:hash(m[2])};
}
async function parseCheckout(req){
 const body=await readEnrollmentBody(req);
 if(!body||Array.isArray(body)||Object.keys(body).length!==2||
   typeof body.sessionId!=='string'||!/^cs_(test|live)_[A-Za-z0-9]{1,200}$/.test(body.sessionId)||
   typeof body.activationToken!=='string'||!shape.test(body.activationToken))throw Error('Invalid checkout');
 return {sessionId:body.sessionId,activationHash:hash(body.activationToken)};
}
export function createNativeSocialHttp({origin,protocol,state,store,revokeSessionHash,record,redeemGoogleInvitation,checkoutActivation,issueGooglePrincipalSession,isReservedGooglePrincipal,privateGoogleProof,privateNominalGoogleProof,proofOnly=false,privatePlatform,unifiedPrincipalLogin=false,now=Date.now}){
 const expected=new URL(origin);
 if(expected.origin!==origin||expected.protocol!=='https:'||!Array.isArray(protocol?.availableProviders)||protocol.availableProviders.some(p=>!known.has(p))||
  typeof protocol.authorize!=='function'||typeof protocol.exchange!=='function'||typeof state?.start!=='function'||typeof state?.consume!=='function'||
  typeof store?.grantFederatedSession!=='function'||typeof revokeSessionHash!=='function'||typeof record!=='function')throw TypeError('Audited OAuth capabilities required');
 const configured=new Set(protocol.availableProviders);
 if(redeemGoogleInvitation!==undefined&&typeof redeemGoogleInvitation!=='function')throw TypeError('Invalid enrollment capability');
 const enrollmentReady=typeof redeemGoogleInvitation==='function'&&configured.has('google');
 if(checkoutActivation!==undefined&&(!configured.has('google')||typeof checkoutActivation?.canClaim!=='function'||typeof checkoutActivation?.redeem!=='function'))
  throw TypeError('Verified Google checkout claim capability required');
 const checkoutReady=checkoutActivation!==undefined;
 if((issueGooglePrincipalSession!==undefined||isReservedGooglePrincipal!==undefined)&&
    (!configured.has('google')||typeof issueGooglePrincipalSession!=='function'||typeof isReservedGooglePrincipal!=='function'))
  throw TypeError('Dedicated verified Google principal capabilities required');
 const principalReady=issueGooglePrincipalSession!==undefined;
 if(typeof unifiedPrincipalLogin!=='boolean'||(unifiedPrincipalLogin&&(!principalReady||origin!=='https://www.nextflowss.com'||
  configured.size!==1||privatePlatform!==undefined||privateGoogleProof!==undefined||proofOnly||enrollmentReady||checkoutReady)))
  throw TypeError('Verified renewal-only Google capability required');
 if(privatePlatform!==undefined&&(!principalReady||typeof privatePlatform?.resolveReviewedBrowser!=='function'||
  typeof privatePlatform?.hasArmedApproval!=='function'))throw TypeError('Reviewed private platform browser required');
 async function resolvePlatformBrowser(req){
  if(req.headers.authorization!==undefined)return null;
  const ref=await privatePlatform.resolveReviewedBrowser(req);
  return typeof ref==='string'&&shape.test(ref)?ref:null;
 }
 if(privateGoogleProof!==undefined&&(!configured.has('google')||typeof privateGoogleProof?.resolvePrivateChannel!=='function'||
  typeof privateGoogleProof?.recordVerifiedSubjectOnce!=='function'))throw TypeError('Restricted private Google proof capabilities required');
 const proofReady=privateGoogleProof!==undefined;
 if(typeof proofOnly!=='boolean'||(proofOnly&&(!proofReady||enrollmentReady||checkoutReady||principalReady)))
  throw TypeError('Invalid identity-only mode');
 const nominalReady=privateNominalGoogleProof!==undefined;
 if(nominalReady&&(!proofOnly||typeof privateNominalGoogleProof?.resolveReviewedAddress!=='function'||
  typeof privateNominalGoogleProof?.recordMatchedSubjectOnce!=='function'))
  throw TypeError('Audited nominal proof-only capabilities required');
 if(proofReady&&privateGoogleProof.claimReviewedPair!==undefined&&typeof privateGoogleProof.claimReviewedPair!=='function')
  throw TypeError('Invalid reviewed proof pairing capability');
 async function resolvePrivateChannel(req){
  const ref=await privateGoogleProof.resolvePrivateChannel(req);
  return typeof ref==='string'&&shape.test(ref)?ref:null;
 }
 // Only the authenticated private channel may choose the protected review; it
 // supplies neither user-supplied identity nor email. Never fall back to the
 // non-nominal recorder when the opted-in listener has no valid review.
 async function resolveNominalScope(channelRef){
  const row=await privateNominalGoogleProof.resolveReviewedAddress({channelRef});
  if(!row||row.channelRef!==channelRef||row.purpose!=='google_nominal_identity_only'||
   !shape.test(typeof row.reviewRef==='string'?row.reviewRef:''))return null;
  const expectedAddress=normalizedNominalAddress(row.expectedAddress);
  if(expectedAddress===null)return null;
  return {reviewRef:row.reviewRef,expectedAddress,binding:hash(channelRef+'\0'+row.reviewRef+'\0'+expectedAddress)};
 }
 return async(req,res)=>{
  const target=String(req.url??''),path=target.split('?')[0];
  if(!socialRoutes.has(path))return reply(res,404,{error:'not_found'});
  try{
   if(!req.socket.encrypted||req.headers.host!==expected.host||target.length>6144)return reply(res,403,{error:'access_denied'});
   if(nominalReady&&(req.socket.remoteAddress!=='127.0.0.1'||
    ['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto'].some(k=>req.headers[k]!==undefined)))
    return reply(res,404,{error:'not_found'});
   const url=new URL(target,origin);
   if(proofOnly&&![privateProofPage,privateProofPair,privateProofStart,'/auth/callback/google'].includes(path))
    return reply(res,404,{error:'not_found'});
   if(path===platformPrivatePage){
    if(!privatePlatform||req.method!=='GET'||url.search||readCookie(req,staffCookie)||
      Number(req.headers['content-length']??0)!==0||req.headers['transfer-encoding']||!await resolvePlatformBrowser(req))
     return reply(res,404,{error:'not_found'});
    return showReviewedPlatformPrivatePage(res);
   }
   if(path==='/auth/providers'){
    if(req.method!=='GET'||url.search)return reply(res,405,{error:'invalid_request'});
    return reply(res,200,{providers:[...configured],...(enrollmentReady?{firstAccess:true}:{}),
     ...(principalReady&&!privatePlatform&&!unifiedPrincipalLogin?{platformPrincipal:true}:{})});
   }
   if(path===privateProofPair){
    if(!proofReady||typeof privateGoogleProof.claimReviewedPair!=='function')return reply(res,404,{error:'not_found'});
    if(req.method==='GET'){
     if(!proofOnly||target!==privateProofPair||req.headers.authorization!==undefined||
      readCookie(req,staffCookie)||readCookie(req,privateProofCookie)||Number(req.headers['content-length']??0)!==0||
      req.headers['transfer-encoding']!==undefined)return reply(res,404,{error:'not_found'});
     return showPrivateGoogleProofPairPage(res);
    }
    if(req.method!=='POST'||url.search||req.headers.origin!==origin||req.headers.authorization||
      readCookie(req,staffCookie)||readCookie(req,privateProofCookie))return reply(res,403,{error:'access_denied'});
    let pairingCode;
    try{
     const body=await readEnrollmentBody(req);
     if(!body||Array.isArray(body)||Object.keys(body).length!==1||
       typeof body.pairingCode!=='string'||!shape.test(body.pairingCode))throw Error('Invalid proof pairing');
     pairingCode=body.pairingCode;
    }catch{return reply(res,400,{error:'invalid_request'});}
    const bearer=await privateGoogleProof.claimReviewedPair(pairingCode);
    if(typeof bearer!=='string'||!shape.test(bearer))return reply(res,404,{error:'not_found'});
    return reply(res,200,{confirmationPath:privateProofPage},{'Set-Cookie':privateProofCookie+'='+bearer+'; '+proofCookieAttrs+'; Max-Age=300'});
   }
   if(path===privateProofPage){
    if(!proofReady||req.method!=='GET'||url.search||readCookie(req,staffCookie)||
      req.headers.authorization||Number(req.headers['content-length']??0)!==0||req.headers['transfer-encoding']||
      !await resolvePrivateChannel(req))return reply(res,404,{error:'not_found'});
    return showPrivateGoogleProofPage(res);
   }
   const provider=path.split('/').at(-1);
   if(!configured.has(provider))return reply(res,404,{error:'not_found'});
   const startingEnrollment=path===startEnrollment;
   const startingCheckout=path===startCheckout;
   const startingPrincipal=path===startPrincipal;
   const startingProof=path===privateProofStart;
   if(startingProof&&!proofReady)return reply(res,404,{error:'not_found'});
   if(startingEnrollment&&!enrollmentReady||startingCheckout&&!checkoutReady||startingPrincipal&&(!principalReady||unifiedPrincipalLogin))return reply(res,404,{error:'not_found'});
   if(startingCheckout||startingEnrollment||startingPrincipal||startingProof||path.startsWith('/auth/start/')){
    if(req.method!=='POST'||url.search||req.headers.origin!==origin||
     (!startingCheckout&&!startingEnrollment&&(Number(req.headers['content-length']??0)!==0||req.headers['transfer-encoding'])))return reply(res,403,{error:'access_denied'});
    if((startingPrincipal||startingProof)&&readCookie(req,staffCookie))return reply(res,403,{error:'access_denied'});
    const privateRef=startingProof?await resolvePrivateChannel(req):null;
    if(startingProof&&!privateRef)return reply(res,403,{error:'access_denied'});
    const nominal=startingProof&&nominalReady?await resolveNominalScope(privateRef):null;
    if(startingProof&&nominalReady&&!nominal)return reply(res,403,{error:'access_denied'});
    const platformRef=startingPrincipal&&privatePlatform?await resolvePlatformBrowser(req):null;
    if(startingPrincipal&&privatePlatform&&(!platformRef||await privatePlatform.hasArmedApproval(platformRef)!==true))
     return reply(res,403,{error:'authorization_not_ready'});
    let enrollment;
    if(startingEnrollment){
     if(readCookie(req,staffCookie))return reply(res,403,{error:'access_denied'});
     try{enrollment=await parseEnrollment(req);}catch{return reply(res,400,{error:'invalid_request'});}
    }
    let checkout;
    if(startingCheckout){
     if(readCookie(req,staffCookie))return reply(res,403,{error:'access_denied'});
     try{checkout=await parseCheckout(req);}catch{return reply(res,400,{error:'invalid_request'});}
     if(await checkoutActivation.canClaim(checkout)!==true)return reply(res,404,{error:'not_found'});
    }
    const stateValue=(startingPrincipal?'platform.':startingProof?'proof.':'')+random(),browser=random(),nonce=random(),verifier=random(),old=readCookie(req,staffCookie);
    const location=protocol.authorize(provider,{state:stateValue,nonce,verifier,enrollment:startingCheckout||startingEnrollment,...(startingPrincipal?{principal:true}:{}),...(startingProof?{privateProof:true,...(nominal?{privateProofEmail:true}:{})}:{}),...(unifiedPrincipalLogin?{chooseGoogleAccount:true}:{})});
    if(await state.start({provider,stateHash:stateDigest(stateValue,startingPrincipal,privateRef,platformRef,nominal?.binding),browserHash:hash(browser),nonceHash:hash(nonce),verifier,previousSessionHash:old?hash(old):null,...(enrollment?{enrollment}:{}),...(checkout?{checkout}:{})})!==true)
     return reply(res,429,{error:'try_later'},{'Retry-After':'60'});
    return reply(res,200,{authorizeUrl:location},{'Set-Cookie':flowCookie+'='+browser+'; '+flowAttrs+'; Max-Age=300'});
   }
   let issued=null,success=false;
   try{
    const params=await paramsFor(req,url,provider);
    const stateValue=field(params,'state'),browser=readCookie(req,flowCookie);
    const principalIntent=principalState.test(stateValue);
    const proofIntent=privateProofState.test(stateValue);
    if((proofOnly&&!proofIntent)||!browser||(!shape.test(stateValue)&&!principalIntent&&!proofIntent)||
       (proofIntent&&(!proofReady||provider!=='google'||readCookie(req,staffCookie)))||
       (principalIntent&&(!principalReady||unifiedPrincipalLogin||provider!=='google')))throw Error('Invalid flow');
    const privateRef=proofIntent?await resolvePrivateChannel(req):null;
    if(proofIntent&&!privateRef)throw Error('Private channel required');
    const nominal=proofIntent&&nominalReady?await resolveNominalScope(privateRef):null;
    if(proofIntent&&nominalReady&&!nominal)throw Error('Private review required');
    const platformRef=principalIntent&&privatePlatform?await resolvePlatformBrowser(req):null;
    if(principalIntent&&privatePlatform&&(!platformRef||await privatePlatform.hasArmedApproval(platformRef)!==true))
     throw Error('Private platform authorization required');
    // Atomic one-use consume, bound to the initiating browser.
    const flow=await state.consume({provider,stateHash:stateDigest(stateValue,principalIntent,privateRef,platformRef,nominal?.binding),browserHash:hash(browser)});
    if(!flow||field(params,'error',true)||
       ((principalIntent||proofIntent)&&(flow.checkout||flow.enrollment||flow.previousSessionHash!==null)))throw Error('Invalid flow');
    const code=field(params,'code');
    const claims=await protocol.exchange(provider,{code,flow,...(nominal?{privateProofEmail:true}:{})});
    if(!claims||typeof claims.issuer!=='string'||typeof claims.subject!=='string'||!claims.subject)throw Error('Invalid claims');
    if(proofIntent){
     if(claims.issuer!=='https://accounts.google.com'||!(/^[A-Za-z0-9_-]{1,255}$/).test(claims.subject)||
       await resolvePrivateChannel(req)!==privateRef)throw Error('Private Google proof rejected');
     let recorded;
     if(nominal){
      const observed=normalizedNominalAddress(claims.verifiedEmail);
      const current=await resolveNominalScope(privateRef);
      if(observed===null||current?.binding!==nominal.binding||!equalAddress(observed,nominal.expectedAddress))
       throw Error('Private Google proof rejected');
      // The dedicated writer revalidates the live review and channel, then
      // atomically records the matched boolean and the digest, not the claim.
      recorded=await privateNominalGoogleProof.recordMatchedSubjectOnce({channelRef:privateRef,
       reviewRef:nominal.reviewRef,issuer:claims.issuer,subjectDigest:hash(claims.subject),expectedAddressMatched:true});
     }else recorded=await privateGoogleProof.recordVerifiedSubjectOnce({channelRef:privateRef,issuer:claims.issuer,subject:claims.subject});
     if(recorded!==true)throw Error('Private Google proof rejected');
     res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8','Set-Cookie':[clearFlow,privateProofCookie+'=; '+proofCookieAttrs+'; Max-Age=0']});
     return res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Identidade Google | Next OS</title><p>Identidade confirmada. Nenhum acesso ao Next OS foi ativado nesta etapa.</p></html>');
    }
    if(flow.checkout){
     if(!checkoutReady||provider!=='google'||typeof claims.verifiedEmail!=='string'||
       await checkoutActivation.redeem({...flow.checkout,issuer:claims.issuer,subject:claims.subject,verifiedEmail:claims.verifiedEmail})!==true)throw Error('Invalid checkout enrollment');
     res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8','Set-Cookie':clearFlow});
     return res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Ativação | Next OS</title><p>Conta vinculada. <a href="/entrar">Entre com Google no Next OS</a>.</p></html>');
    }
    if(flow.enrollment){
     if(!enrollmentReady||provider!=='google'||typeof claims.verifiedEmail!=='string'||
       await redeemGoogleInvitation({...flow.enrollment,issuer:claims.issuer,subject:claims.subject,email:claims.verifiedEmail})!==true)throw Error('Invalid invitation');
     res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8','Set-Cookie':clearFlow});
     return res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Primeiro acesso | Next OS</title><p>Conta vinculada. <a href="/entrar">Volte para entrar com Google</a>.</p></html>');
    }
    let principalSession=principalIntent;
    if(!principalIntent&&principalReady&&provider==='google'){
     const reserved=await isReservedGooglePrincipal({issuer:claims.issuer,subject:claims.subject});
     if(reserved===true&&unifiedPrincipalLogin)principalSession=true;
     else if(reserved!==false)throw Error('Principal route unavailable');
    }
    const seconds=principalSession?(unifiedPrincipalLogin?recurringPrincipalTtlSeconds:principalTtlSeconds):28800;
    const token=random(),tokenHash=hash(token),expires=now()+seconds*1000;
    if(principalSession){
     if(claims.issuer!=='https://accounts.google.com')throw Error('Invalid claims');
     if(privatePlatform&&(await resolvePlatformBrowser(req)!==platformRef||await privatePlatform.hasArmedApproval(platformRef)!==true))
      throw Error('Private platform authorization unavailable');
     // If a privileged issuance response is uncertain, revoke before denial.
     issued=tokenHash;
     if(await issueGooglePrincipalSession({issuer:claims.issuer,subject:claims.subject,tokenHash,expires})!==true)
      throw Error('Principal session denied');
    }else if(await store.grantFederatedSession({provider,issuer:claims.issuer,subject:claims.subject,tokenHash,expires})!==true)
     throw Error('Unknown identity');
    issued=tokenHash;
    // No email matching, account creation or role inheritance.
    await record({action:'federation',outcome:'ok',provider});
    if(flow.previousSessionHash)await revokeSessionHash(flow.previousSessionHash);
    success=true;
    return finish(res,true,staffCookie+'='+token+'; '+staffAttrs+'; Max-Age='+seconds);
   }catch{
    if(issued&&!success){try{await revokeSessionHash(issued);}catch{return reply(res,503,{error:'service_unavailable'},{'Set-Cookie':clearFlow});}}
    try{await record({action:'federation',outcome:'invalid',provider});}catch{return reply(res,503,{error:'service_unavailable'},{'Set-Cookie':clearFlow});}
    return finish(res,false);
   }
  }catch{if(!res.headersSent)return reply(res,503,{error:'service_unavailable'});res.destroy();}
  finally{req.resume();}
 };
}
