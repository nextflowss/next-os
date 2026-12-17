// The isolated commercial surface must never claim the institutional site or legacy fallback.
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const documents=new Set(['/next-os','/next-os/ativar']);
const legal=new Map(['/privacidade.html','/termos.html'].map(x=>['/next-os'+x,x]));
const api=new Set(['/api/v1/public/checkout/start','/api/v1/public/checkout/status','/api/v1/webhooks/stripe']);
const assetPrefix='/nextos-sales/assets/';
const types={js:'text/javascript',css:'text/css',svg:'image/svg+xml',webp:'image/webp',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',woff2:'font/woff2'};
const assetPattern=/^\/nextos-sales\/assets\/[A-Za-z0-9_-]+\.(js|css|svg|webp|png|jpg|jpeg|woff2)$/;
const knownType=path=>path==='/index.html'||legal.has(path)?'text/html':types[assetPattern.exec(path)?.[1]];
const maxFile=8*1024*1024,maxTotal=32*1024*1024;
const denyReferrer={
 'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
 'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
async function checkedFile(path){
 const stat=await lstat(path);
 if(!stat.isFile()||stat.size<1||stat.size>maxFile)throw Error('Invalid sales build artifact');
 return readFile(path);
}
export async function loadNativeSalesAssets({dist}){
 const directory=resolve(dist),sub=join(directory,'assets');
 if(!(await lstat(directory)).isDirectory()||!(await lstat(sub)).isDirectory())throw Error('Sales build missing');
 const files=new Map([['/index.html',await checkedFile(join(directory,'index.html'))]]);
 for(const [route,name] of legal)files.set(route,await checkedFile(join(directory,name)));
 for(const entry of await readdir(sub,{withFileTypes:true})){
  const path=assetPrefix+entry.name;
  if(!entry.isFile()||!knownType(path))throw Error('Unexpected sales build artifact');
  files.set(path,await checkedFile(join(sub,entry.name)));
 }
 return files;
}
export function createNativeSalesSurface({origin,assets,handleCheckout,preview=false}){
 const expected=new URL(origin);
 if(expected.protocol!=='https:'||expected.origin!==origin||!(assets instanceof Map)||typeof preview!=='boolean'||(preview ? handleCheckout!==undefined : typeof handleCheckout!=='function'))
  throw TypeError('Verified HTTPS checkout handler and build required');
 const files=new Map();let total=0,script=false,style=false;
 for(const [path,data] of assets){
  const type=typeof path==='string'?knownType(path):null;
  if(!type||!Buffer.isBuffer(data)||data.length<1||data.length>maxFile)throw TypeError('Invalid sales build artifact');
  total+=data.length;if(total>maxTotal)throw TypeError('Sales build too large');
  script ||= type==='text/javascript';style ||= type==='text/css';
  files.set(path,{type,body:Buffer.from(data)});
 }
 if(!files.has('/index.html')||[...legal.keys()].some(path=>!files.has(path))||!script||!style)
  throw TypeError('Incomplete sales build');
 if(preview){
  const index=files.get('/index.html');
  const html=index.body.toString('utf8');
  if(html.split('</head>').length!==2)throw TypeError('Invalid sales preview document');
  index.body=Buffer.from(html.replace('</head>','<meta name="nextos-sales-preview" content="private"></head>'));
 }
 const isDocument=path=>documents.has(path)&&(!preview||path==='/next-os');
 return Object.freeze({
  matches(path){return isDocument(path)||legal.has(path)||path.startsWith(assetPrefix)||(!preview&&api.has(path));},
  handle(req,res){
   const finish=(status,extra={},body)=>{res.writeHead(status,{...denyReferrer,...extra});res.end(req.method==='HEAD'?undefined:body);};
   if(!req.socket.encrypted||req.headers.host!==expected.host)return finish(403);
   const target=String(req.url??''),path=target.split('?')[0];
   if(target.length>2048||target.includes('#')||/[\\\x00-\x20]/.test(path))return finish(400);
   if(api.has(path)){
    if(preview)return finish(404);
    if(target!==path)return finish(400);
    if(req.method!=='POST')return finish(405,{Allow:'POST'});
    return handleCheckout(req,res);
   }
   if(!['GET','HEAD'].includes(req.method))return finish(405,{Allow:'GET, HEAD'});
   const file=isDocument(path)?files.get('/index.html'):target===path&&path!=='/index.html'?files.get(path):null;
   if(!file)return finish(404);
   const type=/^text\//.test(file.type)?file.type+'; charset=utf-8':file.type;
   return finish(200,{'Content-Type':type},file.body);
  },
 });
}
