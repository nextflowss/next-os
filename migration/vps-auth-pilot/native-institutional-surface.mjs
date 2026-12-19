// An opt-in read-only institutional candidate, never mounted by the staff,
// checkout or public readiness runtime. It has no DB, session or provider.
import {createHash} from 'node:crypto';
import {lstat,readdir,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';

const allowedOrigins=new Set(['https://www.nextflowss.com','https://nextflowss.com']);
const pages=new Set(['/','/sobre','/clientes','/trabalhos','/produtos']);
const assetsPrefix='/nextos-site/assets/';
const paths={website:'/index.html',portfolio:'/api/v1/public/site/portfolio',catalog:'/api/v1/public/site/catalog'};
const logos=['/next-logo-black.webp','/next-logo-white.webp'];
const assetRe=/^\/nextos-site\/assets\/[A-Za-z0-9_-]+\.(js|css)$/;
const fileLimit=8*1024*1024,totalLimit=32*1024*1024,snapshotLimit=2*1024*1024;
const types={js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
const assetType=path=>path===paths.website?'text/html; charset=utf-8':logos.includes(path)?'image/webp':types[assetRe.exec(path)?.[1]];
const invalid=()=>Error('INSTITUTIONAL_PUBLICATION_INVALID');
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(row,fields)=>plain(row)&&Object.keys(row).length===fields.length&&fields.every(key=>Object.hasOwn(row,key));
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const bool=value=>typeof value==='boolean';
const money=value=>Number.isFinite(value)&&typeof value==='number'&&value>=0&&value<=1e12;
const text=(max,min=0)=>value=>typeof value==='string'&&value.length>=min&&value.length<=max&&
 !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const textFields=(fields,max=240)=>Object.fromEntries(fields.split(' ').map(k=>[k,text(max)]));
const numberFields=fields=>Object.fromEntries(fields.split(' ').map(k=>[k,money]));
const metrics='views reach likes comments saved shares total_interactions'.split(' ');
const alwaysTrue=value=>value===true;
const idSet=rows=>{const keys=new Set(rows.map(row=>row.id));if(keys.size!==rows.length)throw invalid();return keys;};

function verifyProjectedRows(rows,contract,limit,requireRows=false){
 if(!Array.isArray(rows)||rows.length>limit||requireRows&&rows.length===0)throw invalid();
 const fields=Object.keys(contract);
 for(const row of rows)if(!exact(row,fields)||fields.some(k=>!contract[k](row[k])))throw invalid();
 return idSet(rows);
}
function checkedMediaOrigins(origins){
 if(!Array.isArray(origins)||origins.length>24||new Set(origins).size!==origins.length)throw invalid();
 for(const item of origins){
  if(typeof item!=='string'||item.length>200)throw invalid();
  let u;try{u=new URL(item);}catch{throw invalid();}
  if(u.origin!==item||u.protocol!=='https:'||u.port||!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(u.hostname)||
   !/[a-z]/.test(u.hostname)||u.hostname.endsWith('.local')||u.hostname.endsWith('.localhost'))throw invalid();
 }
 return new Set(origins);
}
function urlCheck(origins){
 return value=>{
  if(value==='')return true;
  if(!text(5000,1)(value))return false;
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&origins.has(u.origin);}
  catch{return false;}
 };
}
function checkedSnapshot({bytes,reviewedSha256,approvedMediaOrigins}){
 if(!Buffer.isBuffer(bytes)||bytes.length<2||bytes.length>snapshotLimit||
  typeof reviewedSha256!=='string'||!/^[a-f0-9]{64}$/.test(reviewedSha256)||
  createHash('sha256').update(bytes).digest('hex')!==reviewedSha256)throw invalid();
 const hosts=checkedMediaOrigins(approvedMediaOrigins),url=urlCheck(hosts);
 const permalink=urlCheck(new Set(['https://www.instagram.com','https://instagram.com']));
 const root=JSON.parse(bytes.toString('utf8'));
 if(!exact(root,['works','media','products']))throw invalid();
 const works={
  id,nome_do_trabalho:text(240,1),...textFields('slug categoria'),
  ...textFields('resumo desafio solucao servicos_prestados materiais_produzidos resultados',5000),
  capa:url,galeria:text(20000),destaque_home:bool,visivel_no_site:alwaysTrue,ordem_exibicao:money,
 };
 const media={
  id,trabalho_id:id,...textFields('origem tipo_vinculo metricas_origem autor_original instagram_product_type tipo_midia formato data_publicacao username'),
  media_url:url,thumbnail_url:url,permalink,legenda:text(10000),
  ...numberFields('views reach likes comments saved shares total_interactions score_portfolio ordem_exibicao'),
  metricas_json:value=>{
   if(!text(256,1)(value))return false;
   try{
    const raw=JSON.parse(value);
    return exact(raw,['available'])&&plain(raw.available)&&Object.entries(raw.available).every(([k,v])=>metrics.includes(k)&&bool(v));
   }catch{return false;}
  },
  visivel_no_site:alwaysTrue,destaque:bool,
 };
 const deliverable={
  tipo:text(80),nome:text(240),quantidade:money,duracao_max_segundos:money,controle:text(40),
 };
 const products={
  id,nome_produto:text(240,1),...textFields('slug linha categoria_produto tipo_contrato preco_tipo'),
  ...textFields('ideal_para preco_publico_resumo faixa_preco_publica entrega_padrao inclui nao_inclui resumo_comercial beneficios_comerciais',5000),
  preco:money,minimo_meses:money,ordem_exibicao_site:money,destaque_site:bool,
  imagem_capa_site:url,status:value=>value==='ativo',visivel_no_site:alwaysTrue,
  servicos_incluidos:list=>Array.isArray(list)&&list.length<=100&&list.every(text(240)),
  entregaveis:list=>Array.isArray(list)&&list.length<=100&&list.every(row=>exact(row,Object.keys(deliverable))&&Object.entries(deliverable).every(([k,check])=>check(row[k]))),
 };
 const approvedWorkIds=verifyProjectedRows(root.works,works,100,true);
 verifyProjectedRows(root.media,media,300);
 verifyProjectedRows(root.products,products,200,true);
 if(root.media.some(row=>!approvedWorkIds.has(row.trabalho_id)))throw invalid();
 // The original browser never reads free-form `galeria` from this route.
 // Do not send that field, which is not validated as media URLs.
 const portfolio={works:root.works.map(row=>{const safe={...row};delete safe.galeria;return safe;}),media:root.media};
 return {
  hostList:[...hosts],portfolio:Buffer.from(JSON.stringify(portfolio)),
  catalog:Buffer.from(JSON.stringify({products:root.products})),
 };
}

async function checkedFile(path){
 const stat=await lstat(path);
 if(!stat.isFile()||stat.size<1||stat.size>fileLimit)throw invalid();
 return readFile(path);
}
export async function loadNativeInstitutionalAssets(dist){
 const base=resolve(dist),sub=join(base,'assets');
 if(!(await lstat(base)).isDirectory()||!(await lstat(sub)).isDirectory())throw invalid();
 const files=new Map();
 for(const path of [paths.website,...logos])files.set(path,await checkedFile(join(base,path.slice(1))));
 for(const item of await readdir(sub,{withFileTypes:true})){
  const path=assetsPrefix+item.name;
  if(!item.isFile()||!assetType(path))throw invalid();
  files.set(path,await checkedFile(join(sub,item.name)));
 }
 return files;
}

export function createNativeInstitutionalSurface({origin,assets,approvedProjection}={}){
 if(!allowedOrigins.has(origin)||!(assets instanceof Map))throw invalid();
 const expected=new URL(origin),data=checkedSnapshot(approvedProjection??{});
 const files=new Map();let size=0,js=false,css=false;
 for(const [path,body] of assets){
  const type=typeof path==='string'&&assetType(path);
  if(!type||!Buffer.isBuffer(body)||body.length<1||body.length>fileLimit)throw invalid();
  size+=body.length;
  if(size>totalLimit)throw invalid();
  js||=type===types.js;css||=type===types.css;
  files.set(path,{type,body:Buffer.from(body)});
 }
 if(!files.has(paths.website)||logos.some(path=>!files.has(path))||!js||!css)throw invalid();
 const media=data.hostList.join(' '),headers={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: "+media+
   "; media-src 'self' "+media+"; frame-src "+(data.hostList.includes('https://drive.google.com')?'https://drive.google.com':"'none'")+
   "; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
 };
 const isData=path=>path===paths.portfolio||path===paths.catalog;
 return Object.freeze({
  matches:path=>pages.has(path)||isData(path)||logos.includes(path)||path.startsWith(assetsPrefix),
  handle(req,res){
   const finish=(status,extra={},body)=>{res.writeHead(status,{...headers,...extra});res.end(req.method==='HEAD'?undefined:body);};
   if(req.socket?.encrypted!==true||req.headers?.host!==expected.host)return finish(403);
   const target=String(req.url??''),path=target.split('?',1)[0];
   if(target.length>2048||target.includes('#')||/[\\%\x00-\x20]/.test(path))return finish(400);
   if(!['GET','HEAD'].includes(req.method))return finish(405,{Allow:'GET, HEAD'});
   if(isData(path)){
    if(target!==path)return finish(404);
    return finish(200,{'Content-Type':'application/json; charset=utf-8'},
     path===paths.portfolio?data.portfolio:data.catalog);
   }
   const item=pages.has(path)?files.get(paths.website):target===path&&path!==paths.website?files.get(path):null;
   if(!item)return finish(404);
   return finish(200,{'Content-Type':item.type},item.body);
  },
 });
}
