import assert from 'node:assert/strict';
import test from 'node:test';
import {createNativeInstitutionalSurface} from './native-institutional-surface.mjs';
import {approvedInstitutionalFixture,institutionalFixture} from './native-institutional-fixture.mjs';
import {createInstitutionalClient} from './institutional-ui/native-institutional-client.mjs';

const origin='https://www.nextflowss.com', host='www.nextflowss.com';
const assets=()=>new Map(Object.entries({
 '/index.html':'<html>institutional</html>', '/next-logo-black.webp':'fixture-black','/next-logo-white.webp':'fixture-white',
 '/nextos-site/assets/candidate.js':'fixture-script','/nextos-site/assets/candidate.css':'fixture-style',
}).map(([k,v])=>[k,Buffer.from(v)]));
const setup=(config={})=>createNativeInstitutionalSurface({origin,assets:assets(),approvedProjection:approvedInstitutionalFixture(),...config});
function call(site,url,props={}){
 const response={};
 site.handle({url,method:'GET',headers:{host},socket:{encrypted:true},...props},
  {writeHead(status,headers){Object.assign(response,{status,headers});},end(body){response.body=body?.toString();}});
 return response;
}

test('exact institutional documents and read endpoints work without claiming login, leads, billing, portal or readiness',()=>{
 const site=setup();
 for(const path of ['/','/sobre','/clientes','/trabalhos','/produtos']){
  assert.equal(site.matches(path),true);
  const res=call(site,path+'?utm_source=fixture');
  assert.equal(res.status,200);
  assert.equal(res.body,'<html>institutional</html>');
  assert.equal(res.headers['Location'],undefined);
  assert.equal(call(site,path,{method:'HEAD'}).body,undefined);
 }
 for(const path of ['/quiz','/contato','/entrar','/os','/portal','/next-os','/acompanhar/fixture','/health/ready',
  '/auth/callback/google','/api/v1/native/authorized-data','/api/v1/webhooks/stripe','/index.html','/service-worker.js','/produtos/privado']){
  assert.equal(site.matches(path),false);
  assert.equal(call(site,path).status,404);
 }
 assert.equal(call(site,'/nextos-site/assets/candidate.js').status,200);
 assert.equal(call(site,'/nextos-site/assets/private.js').status,404);
 const portfolio=call(site,'/api/v1/public/site/portfolio');
 assert.equal(portfolio.status,200);
 assert.equal(JSON.parse(portfolio.body).works[0].nome_do_trabalho,'Case sintético de teste');
 assert.equal(JSON.parse(portfolio.body).works[0].galeria,undefined);
 assert.equal(JSON.parse(call(site,'/api/v1/public/site/catalog').body).products[0].preco,12);
 assert.equal(call(site,'/api/v1/public/site/catalog?empresaId=other').status,404);
 assert.equal(call(site,'/api/v1/public/site/catalog',{method:'POST'}).status,405);
 assert.match(portfolio.headers['Content-Security-Policy'],/form-action 'none'/);
});
test('HTTPS and exact configured host remain enforced, with no redirect or alias guessing',()=>{
 const site=setup();
 assert.equal(call(site,'/produtos',{headers:{host:'nextflowss.com','x-forwarded-host':host}}).status,403);
 assert.equal(call(site,'/trabalhos',{socket:{encrypted:false}}).status,403);
 assert.equal(call(site,'/pr%6Fdutos').status,400);
 assert.throws(()=>setup({origin:'https://another.invalid'}),/INSTITUTIONAL_PUBLICATION_INVALID/);
});
test('publication requires reviewed bytes and explicit public, tenant-free objects and separately allowed media origins',()=>{
 const a=approvedInstitutionalFixture(), wrong=a.reviewedSha256[0]==='a'?'b':'a';
 assert.throws(()=>setup({approvedProjection:{...a,reviewedSha256:wrong+a.reviewedSha256.slice(1)}}),/INSTITUTIONAL_PUBLICATION_INVALID/);
 for(const change of [
  m=>{m.works[0].visivel_no_site=false;},
  m=>{m.products[0].status='inativo';},
  m=>{m.products[0].empresa_id='not-for-browser';},
  m=>{m.works.push({...m.works[0]});},
  m=>{m.works[0].capa='https://unverified.example.invalid/test.webp';},
  m=>{m.works[0].capa='https://with-creds:password@img.example.invalid/test.webp';},
  m=>{m.works=[];},
  m=>{m.products[0].entregaveis=[{tipo:'video',internal:'not-public'}];},
 ]){
  const changed=institutionalFixture();change(changed);
  assert.throws(()=>setup({approvedProjection:approvedInstitutionalFixture(changed,['https://img.example.invalid'])}),/INSTITUTIONAL_PUBLICATION_INVALID/);
 }
 const valid=institutionalFixture();
 valid.works[0].capa='https://img.example.invalid/reviewed.webp';
 assert.equal(call(setup({approvedProjection:approvedInstitutionalFixture(valid,['https://img.example.invalid'])}),'/api/v1/public/site/portfolio').status,200);
});
test('original readers use only native GET, never pass browser credentials, and reject other SDK operations',async()=>{
 const seen=[];
 const client=createInstitutionalClient(async(path,opts)=>{
  seen.push([path,opts]);return Response.json(path.endsWith('catalog')?{products:[]}:{works:[],media:[]});
 });
 assert.deepEqual(await client.functions.invoke('publicPortfolio',{}),{data:{works:[],media:[]}});
 assert.deepEqual(await client.functions.invoke('publicPortfolio',{operation:'catalog'}),{data:{products:[]}});
 await assert.rejects(()=>client.functions.invoke('capturePublicLead',{}));
 await assert.rejects(()=>client.functions.invoke('publicPortfolio',{operation:'catalog',empresaId:'other'}));
 assert.equal(seen.length,2);
 for(const [path,opts] of seen){
  assert.match(path,/^\/api\/v1\/public\/site\/(catalog|portfolio)$/);
  assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
 }
});
