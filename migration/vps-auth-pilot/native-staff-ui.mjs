import {readFile,readdir,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const routes=new Set(['/os/','/os/saas','/os/hoje','/os/clientes','/os/contratos','/os/catalogo','/os/catalogo/servicos','/os/catalogo/produtos','/os/projetos','/os/ciclos','/os/tarefas','/os/pecas','/os/roteiros','/os/financeiro','/os/financeiro/caixa','/os/financeiro/receber','/os/financeiro/pagar','/os/financeiro/relatorios','/os/financeiro/simulador','/os/trabalhos','/os/mensuracao','/os/central-ia','/os/propostas','/os/docs','/os/onboarding','/os/config','/os/config/eventos','/os/config/assinatura','/os/config/usuarios','/os/config/empresas']);
const redirects=new Map([['/os','/os/'],['/next-os/entrar','/entrar']]);
const mime={js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',ico:'image/x-icon'};
const staticPaths=new Map([
 ['/os/push-worker.js','text/javascript'],['/nextos-ui/manifest.webmanifest','application/manifest+json'],
 ['/next-os-n-v4-192.png','image/png'],['/next-os-n-v4-180.png','image/png'],['/next-os-n-v4-32.png','image/png'],
 ['/next-os-icon-192.png','image/png'],['/next-os-icon-512.png','image/png'],['/next-os-icon.webp','image/webp'],
 ['/next-logo-white.webp','image/webp'],['/next-logo-black.webp','image/webp']
]);
// Documents are public, read-only and independent of checkout or a staff session.
export const nativePublicLegalFiles=Object.freeze(['privacidade','termos'].map(slug=>Object.freeze({
 route:'/next-os/'+slug+'.html',alias:'/next-os/'+slug,file:'native-static/nextos-'+slug+'.html',
 source:'public/next-os/'+slug+'.html'
})));
const legalRoutes=new Map(nativePublicLegalFiles.flatMap(({route,alias})=>[[route,route],[alias,route]]));
const legalType=path=>nativePublicLegalFiles.some(({route})=>route===path)?'text/html':null;
// The build and runtime share one exact allowlist; no dependency on the source checkout.
export const nativeStaffPackagedFiles=Object.freeze([...staticPaths.keys()].filter(path=>path!=='/nextos-ui/manifest.webmanifest').map(route=>Object.freeze({route,file:'native-static/'+route.split('/').at(-1),source:route==='/os/push-worker.js'?'migration/vps-auth-pilot/native-staff-push-worker.js':'public'+route})));
const assetPattern=/^\/nextos-ui\/assets\/[A-Za-z0-9_-]+(?:[A-Za-z0-9_.-])*\.(?:js|css|svg|png|jpe?g|webp|woff2?|ttf|ico)$/;
const assetType=path=>assetPattern.test(path)?mime[path.split('.').at(-1)]:null;
const manifest=JSON.stringify({id:'/os/',name:'Next OS',short_name:'Next OS',start_url:'/os/',scope:'/os/',display:'standalone',background_color:'#050505',theme_color:'#050505',icons:[{src:'/next-os-n-v4-192.png',sizes:'192x192',type:'image/png'},{src:'/next-os-icon-512.png',sizes:'512x512',type:'image/png'}]});
const MAX_FILE=16*1024*1024,MAX_TOTAL=128*1024*1024;
async function checkedFile(path){
 const stat=await lstat(path);
 if(!stat.isFile()||stat.size<1||stat.size>MAX_FILE)throw Error('Invalid native UI artifact');
 return readFile(path);
}
// Only load locally built, reviewed artifacts; never fetch paths from requests.
export async function loadNativeStaffUi({dist}){
 const dir=resolve(dist),assets=new Map();
 const sub=join(dir,'assets');if(!(await lstat(sub)).isDirectory())throw Error('Native UI assets missing');
 assets.set('/index.html',['text/html',await checkedFile(join(dir,'index.html'))]);
 for(const file of await readdir(sub,{withFileTypes:true})){
  const path='/nextos-ui/assets/'+file.name,type=assetType(path);
  if(!file.isFile()||!type)throw Error('Unexpected native UI artifact');
  assets.set(path,[type,await checkedFile(join(sub,file.name))]);
 }
 const staticDir=join(dir,'native-static');
 if(!(await lstat(staticDir)).isDirectory())throw Error('Native UI static artifacts missing');
 for(const {route,file} of nativeStaffPackagedFiles)assets.set(route,[staticPaths.get(route),await checkedFile(join(dir,file))]);
 // Older staff artifacts remain readable. Never enable a partial legal bundle.
 const legal=await Promise.all(nativePublicLegalFiles.map(async({route,file})=>{
  try{return [route,['text/html',await checkedFile(join(dir,file))]];}
  catch(error){if(error?.code!=='ENOENT')throw error;return null;}
 }));
 if(legal.some(Boolean)&&!legal.every(Boolean))throw Error('Incomplete native public legal bundle');
 for(const entry of legal)if(entry)assets.set(...entry);
 assets.set('/nextos-ui/manifest.webmanifest',['application/manifest+json',Buffer.from(manifest)]);
 return assets;
}
export function createNativeStaffUi({origin,assets,hasStaffSession}){
 const expected=new URL(origin);
 if(expected.protocol!=='https:'||expected.origin!==origin||!(assets instanceof Map)||(hasStaffSession!==undefined&&typeof hasStaffSession!=='function'))throw TypeError('HTTPS native UI artifacts required');
 const files=new Map();let total=0,hasScript=false,hasCss=false;
 for(const [path,asset] of assets){
  const type=path==='/index.html'?'text/html':staticPaths.get(path)??legalType(path)??assetType(path);
  if(!type||!Array.isArray(asset)||asset[0]!==type||!Buffer.isBuffer(asset[1])||asset[1].length<1||asset[1].length>MAX_FILE)throw TypeError('Invalid native UI artifact');
  total+=asset[1].length;if(total>MAX_TOTAL)throw TypeError('Native UI bundle too large');
  if(assetPattern.test(path)){hasScript ||= type==='text/javascript';hasCss ||= type==='text/css';}
  files.set(path,[type,Buffer.from(asset[1])]);
 }
 if(!files.has('/index.html')||!hasScript||!hasCss||[...staticPaths.keys()].some(path=>!files.has(path)))throw TypeError('Incomplete native UI bundle');
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
 const legalAvailable=nativePublicLegalFiles.every(({route})=>files.has(route));
 if(!legalAvailable&&nativePublicLegalFiles.some(({route})=>files.has(route)))throw TypeError('Incomplete native public legal bundle');
 return {matches:path=>(legalAvailable&&legalRoutes.has(path))||routes.has(path)||redirects.has(path)||staticPaths.has(path)||path.startsWith('/nextos-ui/assets/'),
  async handle(req,res){
   const finish=(status,more={},body)=>{res.writeHead(status,{...headers,...more});res.end(req.method==='HEAD'?undefined:body);};
   if(!req.socket.encrypted||req.headers.host!==expected.host)return finish(403);
   const path=String(req.url??'').split('?')[0];
   if(!['GET','HEAD'].includes(req.method))return finish(405,{Allow:'GET, HEAD'});
   if(legalAvailable&&legalRoutes.has(path)&&req.url===path){
    const [type,data]=files.get(legalRoutes.get(path));
    return finish(200,{'Content-Type':type+'; charset=utf-8',
     'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"},data);
   }
   if(hasStaffSession&&(path==='/os'||routes.has(path))){
    try{
     if(await hasStaffSession(req.headers.cookie)!==true)return finish(303,{Location:'/entrar'});
    }catch{return finish(503,{'Retry-After':'5'});}
   }
   if(redirects.has(path))return finish(308,{Location:redirects.get(path)});
   const asset=routes.has(path)?files.get('/index.html'):req.url===path?files.get(path):null;
   if(!asset||path==='/index.html')return finish(404);
   const [type,data]=asset;
   return finish(200,{'Content-Type':type,...(path==='/os/push-worker.js'?{'Service-Worker-Allowed':'/os/'}:{})},data);
  }};
}
