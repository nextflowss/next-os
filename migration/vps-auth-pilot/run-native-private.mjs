// Run only as the dedicated systemd account. Never start a test fixture on real data.
import {createServer} from 'node:https';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {
 privateRoles,parsePrivateSettings,readPrivateCredential,parsePrivateKeys,parsePrivateGoogle,
 verifyPrivateTls,openPrivatePools,openPrivateGooglePrincipal,closePrivatePools,loadPrivateAssets,createPrivateHandler
} from './native-private-runtime.mjs';

import {createNativeRuntimeProbe,createPlatformOperationalProbe,serveNativeRuntimeReadiness} from './native-runtime-readiness.mjs';
import {createNativePublicReadiness,serveNativePublicReadiness} from './native-public-readiness.mjs';
import {createPrivatePlatformMtls} from './native-private-platform-mtls.mjs';
import {openPrivateDriveConsent} from './native-private-drive-consent.mjs';
import {openPrivatePortalPdfStore} from './native-private-portal-pdf.mjs';
import {openPrivateContractVersionMetadata} from './native-contract-version-metadata.mjs';
import {openPrivateStaffDisplayFunction} from './native-private-staff-display-function.mjs';

let server,pools,pdfStore,sandbox,platformPrincipal,driveConsent,staffDisplayPool,contractMetadataPool;
async function main(){
 const [mode,...rest]=process.argv.slice(2);
 const dir=process.env.CREDENTIALS_DIRECTORY;
 if(!['--check','--serve'].includes(mode)||rest.length||process.getuid()===0||
 dir!=='/run/credentials/nextos-private.service')throw Error('PRIVATE_RUNTIME_CONFIG_INVALID');
 const read=(name,max)=>readPrivateCredential(dir,name,max);
 const settings=parsePrivateSettings(JSON.parse(await read('settings',4096)));
 const origin=settings.publicPrincipalRenewal?'https://www.nextflowss.com':(settings.privatePlatformOrigin??'https://nextflowss.com');
 const host=new URL(origin).host;
 const passwords=Object.fromEntries(await Promise.all(Object.keys(privateRoles).map(async k=>[k,(await read('db-'+k,256)).trim()])));
 const keys=parsePrivateKeys(Object.fromEntries(await Promise.all(['audit','limiter','identifier','portal','crm','operational'].map(async k=>[k,(await read('key-'+k,256)).trim()]))));
 if(Object.values(keys).some(k=>Object.values(passwords).includes(k.toString('hex'))))throw Error('PRIVATE_RUNTIME_CONFIG_INVALID');
 const google=parsePrivateGoogle(JSON.parse(await read('google',8192)));
 const tls=verifyPrivateTls(await read('tls-cert',65536),await read('tls-key',32768),Date.now(),host);
 const assets=await loadPrivateAssets(dirname(fileURLToPath(import.meta.url)));
 const {default:pg}=await import('pg');
 pools=await openPrivatePools({Pool:pg.Pool,database:settings.database,passwords});
 const excluded=[...Object.values(passwords),...Object.values(keys).map(key=>key.toString('hex'))];
 let privatePlatform;
 if(settings.platformPrincipal){
  const principalPassword=(await read(settings.publicPrincipalRenewal?'db-google_renewal':'db-google_principal',256)).trim();
  platformPrincipal=await openPrivateGooglePrincipal({Pool:pg.Pool,database:settings.database,
   password:principalPassword,
   grantId:(await read('platform-principal-grant',256)).trim(),
   privateActivation:settings.privatePlatformActivation===true,
   renewalOnly:settings.publicPrincipalRenewal===true,
   excluded});
  excluded.push(principalPassword);
  if(settings.privatePlatformActivation)privatePlatform=createPrivatePlatformMtls({origin,
   issuerPool:platformPrincipal.issuerPool,grantId:platformPrincipal.grantId,
   authorization:JSON.parse(await read('platform-private-mtls',35000))});
 }
 let pushOptOutKey;
 if(settings.pushOptOut){
  const value=(await read('key-push',256)).trim();
  if(!/^[a-f0-9]{64}$/.test(value)||excluded.includes(value)||value===google.clientSecret)throw Error('PRIVATE_RUNTIME_CONFIG_INVALID');
  pushOptOutKey=Buffer.from(value,'hex');
  excluded.push(value);
 }
 if(settings.staffDisplayNameEdit){
  const credential=(await read('db-staff_display_cap',256)).trim();
  staffDisplayPool=await openPrivateStaffDisplayFunction({Pool:pg.Pool,database:settings.database,password:credential,excluded:[...excluded,google.clientSecret]});
  excluded.push(credential);
 }
 if(settings.contractVersionMetadataRead){
  const credential=(await read('db-contract_metadata',256)).trim();
  contractMetadataPool=await openPrivateContractVersionMetadata({Pool:pg.Pool,database:settings.database,password:credential,excluded:[...excluded,google.clientSecret]});
  excluded.push(credential);
 }
 if(settings.driveConsent)driveConsent=await openPrivateDriveConsent({Pool:pg.Pool,database:settings.database,read,staffGoogle:google,excluded});
 if(settings.portalPdfs)pdfStore=await openPrivatePortalPdfStore('/var/lib/nextos/private-pdfs');
 if(settings.salesSandbox){
  const {openNativeSalesSandbox}=await import('./native-sales-sandbox.mjs');
  sandbox=await openNativeSalesSandbox({origin,base:dirname(fileURLToPath(import.meta.url)),database:settings.database,Pool:pg.Pool,read,
   excluded:[...Object.values(passwords),...Object.values(keys).map(key=>key.toString('hex'))]});
 }
 let salesPreview;
 if(settings.salesPreview){
  const {loadNativeSalesAssets}=await import('./native-sales-surface.mjs');
  salesPreview=await loadNativeSalesAssets({dist:join(dirname(fileURLToPath(import.meta.url)),'sales-ui','dist')});
 }
 const operationalSignedPolicy=settings.operationalSignedPolicy?{
  envelope:JSON.parse(await read('operational-policy',18000)),verifyKey:await read('operational-policy-public-key',1024)
 }:undefined;
 const handle=await createPrivateHandler({origin,pools,keys,google,firstAccess:settings.firstAccess,googleOnly:settings.googleOnly,assets,portalPdfVersions:settings.portalPdfVersions,readPrivatePdf:pdfStore?.readPrivatePdf,sandbox,salesPreview,platformPrincipal,privatePlatform:privatePlatform?.capability,driveConsent,pushOptOutKey,companyIdentityRead:settings.companyIdentityRead,crmDuplicateMarkerAuthorization:settings.crmDuplicateMarkerAuthorization,projectTaskLifecycleAuthorization:settings.projectTaskLifecycleAuthorization,manualAgendaAuthorization:settings.manualAgendaAuthorization,contractNoteAuthorization:settings.contractNoteAuthorization,operationalSignedPolicy,catalogDraftMetadataAuthorization:settings.catalogDraftMetadataAuthorization,cycleReconciliationRelease:settings.cycleReconciliationRelease,staffDisplayFunctionPool:staffDisplayPool,contractMetadataPool});
 if(mode==='--check'){
  console.log(JSON.stringify({status:'private_configuration_checked',publicReady:false,providerVerified:false}));
  return;
 }
 const probe=createNativeRuntimeProbe({pools,roles:privateRoles,database:settings.database});
 const platformProbe=createPlatformOperationalProbe(pools.operational);
 const publicReady=createNativePublicReadiness({
  postgres_runtime:createNativeRuntimeProbe({pools,roles:privateRoles,database:settings.database,ttlMs:0}),
  tenant_access:createPlatformOperationalProbe(pools.operational),
 });
 server=createServer({...tls,...privatePlatform?.tls,requestTimeout:30000,headersTimeout:10000,keepAliveTimeout:5000,maxHeaderSize:16384},(req,res)=>{
  if(req.socket.encrypted&&req.headers.host===host&&req.url==='/health/live'&&['GET','HEAD'].includes(req.method)){
   res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
   return res.end(req.method==='HEAD'?undefined:'{"status":"private_candidate_alive","publicReady":false}');
  }
  Promise.resolve().then(async()=>{
   if(await serveNativePublicReadiness(req,res,{host,probe:publicReady}))return;
   if(req.url==='/health/private-ready'&&await serveNativeRuntimeReadiness(req,res,{host,probe,platformProbe}))return;
   return handle(req,res);
  }).catch(()=>{
   if(res.headersSent)return res.destroy();
   res.writeHead(503,{'Cache-Control':'no-store','Content-Type':'application/json'});
   res.end('{"error":"private_runtime_unavailable"}');
  });
 });
 server.maxConnections=100;
 await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen({host:'127.0.0.1',port:settings.port,exclusive:true},resolve);
 });
 console.log(JSON.stringify({status:'private_candidate_listening',publicReady:false}));
 await new Promise(resolve=>{
  const stop=()=>{
   const force=setTimeout(()=>server.closeAllConnections(),8000);force.unref();
   server.close(()=>{clearTimeout(force);resolve();});
  };
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
  server.once('error',()=>{process.exitCode=1;stop();});
 });
}
try{await main();}
catch{console.error('NEXTOS_PRIVATE_RUNTIME_BLOCKED');process.exitCode=1;}
finally{
 try{if(sandbox)await sandbox.close();}
 finally{
  try{if(pdfStore)await pdfStore.close();}
  finally{
   try{if(driveConsent)await driveConsent.close();}
   finally{if(pools)await closePrivatePools({...pools,...(platformPrincipal?{platformPrincipal:platformPrincipal.issuerPool}:{}),...(staffDisplayPool?{staffDisplayPool}:{}),...(contractMetadataPool?{contractMetadataPool}:{})});}
  }
 }
}
