import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,symlink,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNativeSalesSurface,loadNativeSalesAssets } from './native-sales-surface.mjs';
import { createNativeSalesRateLimit } from './native-sales-rate-limit.mjs';
const allowed='nextflowss.com',origin='https://'+allowed;
const artifacts=()=>new Map([['/index.html','sales'],['/next-os/termos.html','terms'],['/next-os/privacidade.html','privacy'],
 ['/nextos-sales/assets/sales-ab.js','script'],['/nextos-sales/assets/sales-ab.css','style']].map(([k,v])=>[k,Buffer.from(v)]));
function invoke(surface,url,{method='GET',host=allowed,secure=true}={}){
 const response={};const req={url,method,headers:{host},socket:{encrypted:secure}};
 return Promise.resolve(surface.handle(req,{writeHead:(code,headers)=>Object.assign(response,{code,headers}),end:data=>{response.data=data;}})).then(()=>response);
}
test('commercial page and activation preserve exact routes without broader institutional fallback',async()=>{
 const files=artifacts(),surface=createNativeSalesSurface({origin,assets:files,handleCheckout(){throw Error('unexpected checkout');}});
 files.get('/index.html').fill(79);
 for(const route of ['/next-os','/next-os?checkout=cancelado','/next-os/ativar?session_id=cs_test_a']){
  assert.equal(surface.matches(route.split('?')[0]),true);
  const response=await invoke(surface,route);
  assert.equal(response.code,200);assert.equal(response.data.toString(),'sales');
  assert.equal(response.headers['Referrer-Policy'],'no-referrer');assert.equal(response.headers['Cache-Control'],'no-store');
  assert.match(response.headers['Content-Security-Policy'],/connect-src 'self';/);
 }
 assert.equal((await invoke(surface,'/next-os/termos.html')).data.toString(),'terms');
 assert.equal((await invoke(surface,'/next-os/privacidade.html')).data.toString(),'privacy');
 for(const route of ['/','/os','/portal','/next-os/estranho','/api/v1/webhooks/stripeOther','/api/v1/public/checkout/start/']){
  assert.equal(surface.matches(route),false);assert.equal((await invoke(surface,route)).code,404);
 }
 assert.equal((await invoke(surface,'/nextos-sales/assets/not-a-file.js')).code,404);
 assert.equal((await invoke(surface,'/nextos-sales/assets/sales-ab.js?anything')).code,404);
 assert.equal((await invoke(surface,'/next-os',{method:'HEAD'})).data,undefined);
 assert.equal((await invoke(surface,'/next-os',{method:'POST'})).code,405);
});
test('only exact TLS POST paths reach billing including raw untouched webhook',async()=>{
 const seen=[],surface=createNativeSalesSurface({origin,assets:artifacts(),handleCheckout(req,res){seen.push(req.url);res.writeHead(204,{});res.end();}});
 const webhook='/api/v1/webhooks/stripe';
 assert.equal((await invoke(surface,webhook,{secure:false,method:'POST'})).code,403);
 assert.equal((await invoke(surface,webhook,{host:'elsewhere.invalid',method:'POST'})).code,403);
 assert.equal((await invoke(surface,webhook)).code,405);
 assert.equal((await invoke(surface,webhook+'?retry=1',{method:'POST'})).code,400);
 assert.deepEqual(seen,[]);
 for(const url of ['/api/v1/public/checkout/start','/api/v1/public/checkout/status',webhook]){
  assert.equal((await invoke(surface,url,{method:'POST'})).code,204);
 }
 assert.deepEqual(seen,['/api/v1/public/checkout/start','/api/v1/public/checkout/status',webhook]);
});
test('allowlist requires the reviewed assets and rejects symbolic links',async()=>{
 const path=await mkdtemp(join(tmpdir(),'sales-asset-test-'));
 try{
  await mkdir(join(path,'assets'));
  for(const [name,body] of artifacts()){
   const basename=name.split('/').at(-1);await writeFile(join(path,name.includes('/assets/')?'assets':'',basename),body);
  }
  const loaded=await loadNativeSalesAssets({dist:path});
  assert.doesNotThrow(()=>createNativeSalesSurface({origin,assets:loaded,handleCheckout(){}}));
  await symlink(join(path,'index.html'),join(path,'assets','unreviewed.js'));
  await assert.rejects(loadNativeSalesAssets({dist:path}),/Unexpected/);
  loaded.delete('/next-os/termos.html');
  assert.throws(()=>createNativeSalesSurface({origin,assets:loaded,handleCheckout(){}}),/Incomplete/);
 }finally{await rm(path,{force:true,recursive:true});}
});
test('durable limiter receives only a valid HMAC digest and validated scope',async()=>{
 const calls=[];
 const limit=createNativeSalesRateLimit({query:async(sql,args)=>{calls.push(args);return {rows:[{allowed:true}]};}});
 assert.equal(await limit({kind:'start',key:'someone@example.com'}),false);
 assert.equal(await limit({kind:'bogus',key:'a'.repeat(64)}),false);
 assert.equal(await limit({kind:'status',key:'a'.repeat(64)}),true);
 assert.deepEqual(calls,[['status','a'.repeat(64)]]);
 await assert.rejects(createNativeSalesRateLimit({query:async()=>{throw Error('db unavailable');}})({kind:'start',key:'b'.repeat(64)}),/db unavailable/);
});

test('private preview serves the commercial document, never checkout or activation',async()=>{
 const assets=artifacts();
 assets.set('/index.html',Buffer.from('<html><head></head><body>Next OS</body></html>'));
 const surface=createNativeSalesSurface({origin,assets,preview:true});
 const response=await invoke(surface,'/next-os');
 assert.equal(response.code,200);
 assert.match(response.data.toString(),/name="nextos-sales-preview" content="private"/);
 assert.equal((await invoke(surface,'/nextos-sales/assets/sales-ab.js')).code,200);
 assert.equal(surface.matches('/next-os/ativar'),false);
 assert.equal((await invoke(surface,'/next-os/ativar')).code,404);
 for(const path of ['/api/v1/public/checkout/start','/api/v1/public/checkout/status','/api/v1/webhooks/stripe']){
  assert.equal(surface.matches(path),false);
  assert.equal((await invoke(surface,path,{method:'POST'})).code,404);
 }
 assert.throws(()=>createNativeSalesSurface({origin,assets,preview:true,handleCheckout(){}}));
});
