import {serveNativePublicReadiness} from './native-public-readiness.mjs';
import {createGooglePrincipalSessionIssuer,createGooglePrincipalReservationCheck} from './native-platform-principal.mjs';
import {createNativeSalesSurface} from './native-sales-surface.mjs';
import {createNativeDriveConsentHttp,driveConsentPaths} from './native-drive-consent-http.mjs';
import {postgresDriveConsentState} from './native-drive-consent-state.mjs';
import {createDriveConsentVault} from './native-drive-consent-vault.mjs';
const driveConsentRoutes=new Set(Object.values(driveConsentPaths));
import {createNativeLoginUi,nativeLoginRoutes} from './native-login-ui.mjs';
import {createNativeStaffUi} from './native-staff-ui.mjs';
import {createSocialProtocol} from './native-social-protocol.mjs';
import {postgresSocialState,postgresSocialFederation,postgresGoogleStaffEnrollment} from './native-social-state.mjs';
import {createNativeSocialHttp,socialRoutes} from './native-social-http.mjs';
import {createPilotHandler} from './http.mjs';
import {createPilotPortal} from './portal.mjs';
import {postgresPortal} from './portal-postgres.mjs';
import {createIdentifierLogin} from './identifier.mjs';
import {createStaffRuntime,postgresStaffLimiter} from './staff-runtime.mjs';
import {postgresAuditAppend,createPrivacyAudit} from './privacy-audit.mjs';
import {createStaffClients} from './staff-clients.mjs';
import {createStaffDeliveries} from './staff-deliveries.mjs';
import {createClientEditor} from './native-crm-editor.mjs';
import {createNativeCrmHttp} from './native-crm-http.mjs';
import {createCrmPanel,crmPanelRoutes} from './native-crm-panel.mjs';
import {postgresStore} from './postgres.mjs';
import {createStaffWeb} from './staff-web.mjs';
import {createStaffWorkspaces,createStaffWorkspaceReader} from './staff-workspaces.mjs';
import {createStaffProjects} from './staff-projects.mjs';

import {createStaffPanel,panelRoutes} from './staff-panel.mjs';

const staffRoutes=new Set(['/entrar','/entrar/estilo.css','/entrar/sessao.js','/pilot/staff/login','/pilot/staff/access',
 '/pilot/staff/logout','/api/v1/staff/projects','/api/v1/staff/workspaces']);
const portalRoutes=new Set(['/portal','/pilot/portal/preview.css','/pilot/portal/preview.js','/pilot/portal/pin',
 '/pilot/portal/access','/pilot/portal/leave','/pilot/portal/client.pdf','/pilot/portal/contract',
 '/pilot/portal/contract.pdf','/pilot/portal/receipt.pdf']);

function fail(res,status,error){
 if(res.headersSent){res.destroy();return;}
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
 res.end(JSON.stringify({error}));
}

/** Internal HTTPS candidate. Never treats the two pilots as the complete /os application. */
export async function createUnifiedCandidate({origin,pools,staffKeys,portalKey,identifierKey,portalCrypto,readPrivatePdf,reactAssets=new Map(),nativeLoginAssets,nativeStaffAssets,crmEdit,operational,social,driveConsent,portalPdfVersions=false,sales,googleOnly=false}){
 const expected=new URL(origin);
 if(typeof googleOnly!=='boolean'||(googleOnly&&(!social?.providers?.google||nativeLoginAssets===undefined)))
  throw TypeError('Google-only login requires Google OAuth and the native login build');
 const saleSurface=sales===undefined?null:createNativeSalesSurface({origin,assets:sales.assets,handleCheckout:sales.handleCheckout,preview:sales.preview});
 if(expected.protocol!=='https:'||expected.origin!==origin||
  !['auth','audit','limiter','projects','portal'].every(k=>typeof pools?.[k]?.query==='function')||
  new Set(['auth','audit','limiter','projects','portal'].map(k=>pools[k])).size!==5||
  typeof readPrivatePdf!=='function'||!(reactAssets instanceof Map)||
  !Buffer.isBuffer(identifierKey)||identifierKey.length<32||
  typeof portalKey!=='string'||!/^[a-f0-9]{64}$/.test(portalKey))
    throw TypeError('Separate DB capabilities, dedicated keys and HTTPS are required');
 const clientPool=pools.clients;
 if(clientPool!==undefined&&(typeof clientPool?.query!=='function'||['auth','audit','limiter','projects','portal'].some(k=>pools[k]===clientPool)))
  throw TypeError('Separate clients read capability required');
 const deliveryPool=pools.deliveries;
 if(deliveryPool!==undefined&&(typeof deliveryPool?.query!=='function'||['auth','audit','limiter','projects','portal','clients'].some(k=>pools[k]===deliveryPool)))throw TypeError('Separate deliveries read capability required');
 const deliveries=deliveryPool===undefined?null:createStaffDeliveries({origin,pool:deliveryPool});
 if(crmEdit!==undefined&&(!clientPool||typeof crmEdit?.withTransaction!=='function'))throw TypeError('Canonical CRM capability required');
 if(operational!==undefined&&typeof operational?.withTransaction!=='function')throw TypeError('Dedicated native operational transaction required');
 const keys=[staffKeys?.auditKey,staffKeys?.limiterKey,identifierKey,Buffer.from(portalKey,'hex'),...(crmEdit===undefined?[]:[crmEdit.key]),...(operational===undefined?[]:[operational.key]),...(operational?.push===undefined?[]:[operational.push.key])];
 if(keys.some(k=>!Buffer.isBuffer(k)||k.length!==32)||new Set(keys.map(k=>k.toString('hex'))).size!==keys.length)
  throw TypeError('All session and privacy keys must be independent');
 const verifiedAssets=new Map();
 for(const [path,asset] of reactAssets){
  if(path!=='/index.html'&&!/^\/assets\/[A-Za-z0-9_-]+\.(?:js|css)$/.test(path))
   throw TypeError('Unexpected portal asset');
  const type=path==='/index.html'?'text/html':path.endsWith('.js')?'text/javascript':'text/css';
  if(!Array.isArray(asset)||asset[0]!==type||!(typeof asset[1]==='string'||Buffer.isBuffer(asset[1])))
   throw TypeError('Unexpected asset MIME type');
  verifiedAssets.set(path,[asset[0],asset[1]]);
 }
 const runtime=await createStaffRuntime({origin,store:postgresStore(pools.auth),
  append:postgresAuditAppend(pools.audit),consume:postgresStaffLimiter(pools.limiter),auditKey:staffKeys.auditKey,limiterKey:staffKeys.limiterKey});
 let socialAuth=null;
 if(social!==undefined){
  const googleProviders=social.providers?.google?{google:social.providers.google}:{};
  if(social.checkoutActivation!==undefined&&!saleSurface)throw TypeError('Checkout surface required for sales OAuth');
  const platformPrincipal=social.platformPrincipal;
  if(platformPrincipal!==undefined&&(!googleProviders.google||!platformPrincipal||typeof platformPrincipal!=='object'||
     Object.keys(platformPrincipal).some(key=>!['issuerPool','grantId','renewalOnly'].includes(key))||
     !Object.hasOwn(platformPrincipal,'issuerPool')||!Object.hasOwn(platformPrincipal,'grantId')||
     (Object.hasOwn(platformPrincipal,'renewalOnly')&&platformPrincipal.renewalOnly!==true)||
     (platformPrincipal.renewalOnly===true&&(origin!=='https://www.nextflowss.com'||social.privatePlatform!==undefined||social.privateGoogleProof!==undefined))))
   throw TypeError('Separate verified Google platform principal capability required');
  const capabilities=[social.statePool,social.federationPool,...(social.enrollmentPool===undefined?[]:[social.enrollmentPool]),
    ...(platformPrincipal===undefined?[]:[platformPrincipal.issuerPool])];
  if(capabilities.some(p=>typeof p?.query!=='function'||Object.values(pools).includes(p))||new Set(capabilities).size!==capabilities.length)throw TypeError('Separate OAuth state and federation capabilities required');
  if(social.enrollmentPool!==undefined&&!googleProviders.google)throw TypeError('Google staff OAuth required for first access');
  socialAuth=createNativeSocialHttp({origin,protocol:createSocialProtocol({origin,providers:googleProviders,fetcher:social.fetcher}),
   state:postgresSocialState(social.statePool,{enrollmentEnabled:social.enrollmentPool!==undefined,checkoutEnabled:social.checkoutActivation!==undefined}),
   checkoutActivation:social.checkoutActivation,
   privateGoogleProof:social.privateGoogleProof,
   privatePlatform:social.privatePlatform,
   unifiedPrincipalLogin:platformPrincipal?.renewalOnly===true,
   ...(platformPrincipal===undefined?{}:{issueGooglePrincipalSession:createGooglePrincipalSessionIssuer({
     pool:platformPrincipal.issuerPool,grantId:platformPrincipal.grantId,renewalOnly:platformPrincipal.renewalOnly}),
      isReservedGooglePrincipal:createGooglePrincipalReservationCheck({
       pool:platformPrincipal.issuerPool,grantId:platformPrincipal.grantId,renewalOnly:platformPrincipal.renewalOnly})}),
   ...(social.enrollmentPool===undefined?{}:{redeemGoogleInvitation:postgresGoogleStaffEnrollment(social.enrollmentPool)}),store:postgresSocialFederation(social.federationPool),
   revokeSessionHash:hash=>postgresStore(pools.auth).revokeSession(hash),
   record:createPrivacyAudit({key:staffKeys.auditKey,append:postgresAuditAppend(pools.audit)})});
 }
 let driveAuth=null;
 if(driveConsent!==undefined){
  const {statePool,key,vaultPool,vaultKey,clientId,clientSecret,fetcher}=driveConsent;
  const dedicated=[statePool,vaultPool];
  if(statePool===vaultPool||!Buffer.isBuffer(key)||!Buffer.isBuffer(vaultKey)||key.equals(vaultKey)||
     dedicated.some(p=>typeof p?.query!=='function'||Object.values(pools).includes(p)||p===social?.statePool||p===social?.federationPool||p===social?.enrollmentPool||p===social?.platformPrincipal?.issuerPool))
   throw TypeError('Separate Drive OAuth state and vault pools and keys required');
  driveAuth=createNativeDriveConsentHttp({origin,clientId,clientSecret,fetcher,
   ...createDriveConsentVault({pool:vaultPool,key:vaultKey}),store:postgresDriveConsentState(statePool,key)});
 }
 const nativeLoginUi=nativeLoginAssets===undefined?null:createNativeLoginUi({origin,assets:nativeLoginAssets,googleOnly});
 if(nativeStaffAssets!==undefined&&!operational)throw TypeError('Native operational API required for original staff UI');
 const readWorkspaces=createStaffWorkspaceReader(pools.projects);
 const originalStaff=nativeStaffAssets===undefined?null:createNativeStaffUi({origin,assets:nativeStaffAssets,
  ...(googleOnly?{hasStaffSession:async cookie=>(await readWorkspaces(cookie))!==null}:{})});
 const panel=createStaffPanel({origin,readWorkspaces,crmEnabled:clientPool!==undefined,deliveriesEnabled:deliveries!==null});
 const team=createStaffWeb({origin,runtime,panelEnabled:true,staffProjects:createStaffProjects({origin,pool:pools.projects}),
  staffWorkspaces:createStaffWorkspaces({origin,readWorkspaces})});
 const clients=clientPool===undefined?null:createStaffClients({origin,pool:clientPool,record:createPrivacyAudit({key:staffKeys.auditKey,append:postgresAuditAppend(pools.audit)})});
 const editor=crmEdit===undefined?null:createNativeCrmHttp({origin,editor:createClientEditor({withTransaction:crmEdit.withTransaction,key:crmEdit.key,
  record:createPrivacyAudit({key:staffKeys.auditKey,append:postgresAuditAppend(pools.audit)})})});
 const crmPanel=clientPool===undefined?null:createCrmPanel({origin,readWorkspaces,editorEnabled:editor!==null});
 let nativeOperational=null;
 if(operational!==undefined){
  const {createNativeOperationalService}=await import('./native-operational-service.mjs');
  const {createNativeOperationalHttp}=await import('./native-operational-http.mjs');
  const executeOperational=createNativeOperationalService({withTransaction:operational.withTransaction,key:operational.key,push:operational.push,companyIdentityRead:operational.companyIdentityRead,crmDuplicateMarkerAuthorization:operational.crmDuplicateMarkerAuthorization,projectTaskLifecycleAuthorization:operational.projectTaskLifecycleAuthorization,manualAgendaAuthorization:operational.manualAgendaAuthorization,contractNoteAuthorization:operational.contractNoteAuthorization,catalogDraftMetadataAuthorization:operational.catalogDraftMetadataAuthorization,operationalPolicy:operational.operationalPolicy,staffDisplayCapability:operational.staffDisplayCapability,contractVersionMetadata:operational.contractVersionMetadata,threeStageEnabled:operational.threeStageEnabled===true,requireFinanceNomination:operational.requireFinanceNomination,
   record:createPrivacyAudit({key:staffKeys.auditKey,append:postgresAuditAppend(pools.audit)})});
  const cycleQa=operational.cycleReconciliationQa;
  let execute=executeOperational;
  if(cycleQa!==undefined){
   if(cycleQa.withTransaction===operational.withTransaction||!Buffer.isBuffer(cycleQa.key)||cycleQa.key.equals(operational.key))
    throw TypeError('Separate cycle QA capability required');
   const {createCycleConfirmationQaDispatch}=await import('./native-cycle-confirmation-qa-dispatch.mjs');
   execute=createCycleConfirmationQaDispatch({...cycleQa,executeOperational});
  }
  nativeOperational=createNativeOperationalHttp({origin,transcription:operational.transcription,execute});
 }
 const portal=createPilotHandler({origin,preview:true,reactAssets:verifiedAssets,identifierLogin:createIdentifierLogin(pools.portal,identifierKey),
  portal:createPilotPortal({...postgresPortal(pools.portal,readPrivatePdf,{approvedVersions:portalPdfVersions}),secret:portalKey,crypto:portalCrypto})});
 return async (req,res)=>{
  if(!req.socket.encrypted||req.headers.host!==expected.host)return fail(res,403,'origin_required');
  const target=String(req.url??''),path=target.split('?')[0];
  if(target.length>((socialAuth&&socialRoutes.has(path)||driveAuth&&driveConsentRoutes.has(path))?6144:2048)||!path.startsWith('/')||path.startsWith('//')||/[\\%#\x00-\x20]/.test(path))
   return fail(res,400,'invalid_request');
  // Deny all staff password entrypoints before body, limiter, DB or UI fallback.
  if(googleOnly&&['/pilot/staff/login','/entrar/estilo.css','/entrar/sessao.js'].includes(path))return fail(res,404,'not_found');
  if(saleSurface?.matches(path))return saleSurface.handle(req,res);
  if(socialAuth&&socialRoutes.has(path))return socialAuth(req,res);
  if(driveAuth&&driveConsentRoutes.has(path))return driveAuth(req,res);
  if(originalStaff?.matches(path))return originalStaff.handle(req,res);
  // Unknown /os modules and shared webhooks remain deliberately unclaimed.
  if(crmPanelRoutes.has(path)&&crmPanel)return crmPanel(req,res);
  if((path==='/api/v1/staff/client'||path==='/api/v1/staff/client/edit')&&editor)return editor(req,res,()=>fail(res,404,'not_found'));
  if(path==='/api/v1/native/authorized-data'&&nativeOperational)return nativeOperational(req,res,()=>fail(res,404,'not_found'));
  if(nativeLoginUi&&nativeLoginRoutes.has(path))return nativeLoginUi(req,res);
  if(panelRoutes.has(path))return panel(req,res);
  if(path==='/api/v1/staff/clients'&&clients)return clients(req,res,()=>fail(res,404,'not_found'));
  if(path==='/api/v1/staff/deliveries'&&deliveries)return deliveries(req,res);
  if(staffRoutes.has(path))return team(req,res);
  if(portalRoutes.has(path)||/^\/acompanhar\/[A-Za-z0-9_-]{1,120}$/.test(path)||
     (path.startsWith('/assets/')&&verifiedAssets.has(path)))return portal(req,res);
  if(path==='/health/ready'&&await serveNativePublicReadiness(req,res,{host:expected.host,probe:undefined}))return;
  if(path==='/health/ready')return fail(res,503,'unavailable');
  return fail(res,404,'not_found');
 };
}
