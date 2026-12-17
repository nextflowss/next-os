import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import { createNativeSalesHttp } from './native-sales-http.mjs';
import { createNativeStripeProvider } from './native-sales-stripe.mjs';
import { createNativeSalesStore } from './native-sales-store.mjs';
import { createNativeSalesActivationRead,createNativeSalesEnrollment,createNativeSalesProvisionedRead } from './native-sales-entitlement.mjs';
import { createNativeSalesRateLimit } from './native-sales-rate-limit.mjs';
import { loadNativeSalesAssets } from './native-sales-surface.mjs';

const roles={sales:'nextos_app_sales',enroll:'nextos_app_sales_enroll'};
const names=['start','business','pro','pro_max'];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const testDb=x=>typeof x==='string'&&/^nextos_migration_sales_[a-z0-9_]{3,48}$/.test(x);
const blocked=()=>Error('NEXTOS_SALES_SANDBOX_NOT_READY');
const text=(x,re,max)=>typeof x==='string'&&x.length<=max&&re.test(x);
export function parseSalesSandboxCredentials(database,value,excluded=[]){
 if(!testDb(database)||!value||typeof value!=='object'||Array.isArray(value)||
  Object.keys(value).sort().join(',')!=='accountId,activationKey,apiKey,emailKey,prices,webhookSecret'||
  !text(value.accountId,/^acct_[A-Za-z0-9]+$/,128)||
  !text(value.apiKey,/^rk_test_[A-Za-z0-9]+$/,512)||
  !text(value.webhookSecret,/^whsec_[A-Za-z0-9]+$/,512)||!hex(value.activationKey)||!hex(value.emailKey)||
  value.activationKey===value.emailKey||excluded.includes(value.activationKey)||excluded.includes(value.emailKey)||
  !value.prices||Object.keys(value.prices).sort().join(',')!==[...names].sort().join(',')||
  names.some(n=>!text(value.prices[n],/^price_[A-Za-z0-9]+$/,128))||new Set(Object.values(value.prices)).size!==names.length)throw blocked();
 return {...value,plans:Object.fromEntries(names.map(n=>[n,{priceId:value.prices[n]}]))};
}
async function assertRole(pool,role,database){
 const r=await pool.query(`SELECT current_database()=$1 AND current_user=$2 AND session_user=current_user
   AND r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls OR r.rolinherit)
   AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
   AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relowner=r.oid)
   AND NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspowner=r.oid)
   AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.proowner=r.oid)
   AND NOT has_database_privilege(current_user,current_database(),'CREATE')
   AND NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND has_schema_privilege(current_user,n.oid,'CREATE'))
   AND NOT has_table_privilege(current_user,'nextos_auth.identity','INSERT,UPDATE,DELETE')
   AND has_function_privilege(current_user,'nextos_sales.redeem_workspace_checkout(text,text,text,text,text)','EXECUTE')=($2='nextos_app_sales_enroll')
   AS valid FROM pg_roles r WHERE r.rolname=current_user`,[database,role]);
 if(r.rows.length!==1||r.rows[0].valid!==true)throw blocked();
}
export async function openNativeSalesSandbox({origin,base,database,Pool,read,excluded=[]}){
 if(origin!=='https://nextflowss.com'||!testDb(database)||typeof Pool!=='function'||typeof read!=='function')throw blocked();
 const credentials=parseSalesSandboxCredentials(database,JSON.parse(await read('sales-sandbox',8192)),excluded);
 const passwords=await Promise.all([read('db-sales',256),read('db-sales-enroll',256)]).then(all=>all.map(x=>x.trim()));
 if(passwords.some(x=>!hex(x)||excluded.includes(x)||x===credentials.activationKey||x===credentials.emailKey)||passwords[0]===passwords[1])throw blocked();
 const pools={};
 const close=()=>Promise.allSettled(Object.values(pools).map(p=>p.end()));
 try{
  for(const [i,kind] of Object.keys(roles).entries()){
   const pool=new Pool({host:'/run/nextos/postgres',ssl:false,port:5432,user:roles[kind],database,password:passwords[i],max:2,connectionTimeoutMillis:3000,statement_timeout:6000,application_name:'nextos-sales-sandbox'});
   pools[kind]=pool;
   pool.on('error',()=>console.error('NEXTOS_SALES_SANDBOX_IDLE_DB_ERROR'));
   await assertRole(pool,roles[kind],database);
  }
  const activationKey=Buffer.from(credentials.activationKey,'hex');
  const store=createNativeSalesStore(pools.sales,{emailKey:Buffer.from(credentials.emailKey,'hex'),
   readProvisioned:createNativeSalesProvisionedRead({pool:pools.sales}),
   readActivationAvailable:createNativeSalesActivationRead({pool:pools.sales})});
  const rateLimit=createNativeSalesRateLimit(pools.sales);
  const stripe=createNativeStripeProvider({apiKey:credentials.apiKey,accountId:credentials.accountId,livemode:false});
  const handleCheckout=createNativeSalesHttp({origin,plans:credentials.plans,stripe,store,activationKey,
   webhookSecret:credentials.webhookSecret,rateLimit,activationEnabled:true});
  const assets=await loadNativeSalesAssets({dist:join(base,'sales-ui','dist')});
  const sales={assets,handleCheckout};
  const checkoutActivation={
   async canClaim(input){
    const key=createHmac('sha256',activationKey).update('nextos-sales-oauth-claim/global').digest('hex');
    if(await rateLimit({kind:'status',key})!==true)return false;
    return (await store.readStatus(input))?.ativacaoDisponivel===true;
   },
   redeem:createNativeSalesEnrollment({pool:pools.enroll}),
  };
  return {sales,checkoutActivation,close};
 }catch(error){await close();throw error;}
}
