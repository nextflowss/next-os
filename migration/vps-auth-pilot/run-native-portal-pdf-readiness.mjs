// Explicit offline invocation, only a protected local Unix socket; no configuration or vault writes.
import {openPrivatePortalPdfStore} from './native-private-portal-pdf.mjs';
import {summarizePortalPdfReadiness} from './native-portal-pdf-readiness.mjs';
const db=process.env.PGDATABASE, host=process.env.PGHOST, user=process.env.PGUSER;
const vaultPath=process.argv[2];
let pool,vault,vaultStatus='not_requested';
try{
 if(process.argv.length>3||!/^nextos_[a-z0-9_]{1,50}$/.test(db??'')||
  !/^\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/.test(host??'')||host.split('/').some(p=>p==='.'||p==='..')||
  !/^[a-z][a-z0-9_]{1,62}$/.test(user??''))throw Error('INVALID');
 const {default:{Pool}}=await import('pg');
 pool=new Pool({database:db,host,user,max:1,connectionTimeoutMillis:3000});
 if(vaultPath){
  try{vault=await openPrivatePortalPdfStore(vaultPath);vaultStatus='verified_manifest_opened';}
  catch{vaultStatus='unavailable';}
 }
 const result=await summarizePortalPdfReadiness({pool,expectedDatabase:db,readVaultPdf:vault?.readPrivatePdf});
 console.log(JSON.stringify({...result,vaultStatus}));
}catch{
 console.error('PORTAL_PREFLIGHT_UNAVAILABLE: confira o socket, o papel leitor, o schema e o cofre privados.');
 process.exitCode=1;
}finally{
 await Promise.allSettled([vault?.close(),pool?.end()]);
}
