// Explicit local fixture. No production origin, data, provider or credentials.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,X509Certificate} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:https';
import {tmpdir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createNativeInstitutionalSurface,loadNativeInstitutionalAssets} from './native-institutional-surface.mjs';
import {approvedInstitutionalFixture} from './native-institutional-fixture.mjs';

const playwrightPath=process.env.NEXTOS_QA_PLAYWRIGHT,executablePath=process.env.NEXTOS_QA_CHROME;
if(!playwrightPath||!isAbsolute(playwrightPath)||!executablePath||!isAbsolute(executablePath))throw Error('Local browser fixture prerequisites unavailable');
const {chromium}=await import(pathToFileURL(playwrightPath).href);
const host='www.nextflowss.com',origin='https://'+host;
const directory=await mkdtemp(join(tmpdir(),'nextos-site-browser-'));
let browser,server;
const observations=[];
try{
 const certPath=join(directory,'cert.pem'),keyPath=join(directory,'key.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
  '-subj','/CN='+host,'-addext','subjectAltName=DNS:'+host,'-keyout',keyPath,'-out',certPath],{stdio:'ignore'});
 const cert=await readFile(certPath),key=await readFile(keyPath);
 const spki=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
 const surface=createNativeInstitutionalSurface({origin,
  assets:await loadNativeInstitutionalAssets(new URL('./institutional-ui/dist',import.meta.url).pathname),
  approvedProjection:approvedInstitutionalFixture()});
 server=createServer({cert,key},(req,res)=>{
  const path=req.url?.split('?',1)[0];
  res.once('finish',()=>observations.push({path,status:res.statusCode,cookie:req.headers.cookie}));
  if(surface.matches(path))return surface.handle(req,res);
  res.writeHead(404,{'Content-Type':'text/plain','Cache-Control':'no-store'});
  return res.end('Unowned fixture route');
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 browser=await chromium.launch({executablePath,headless:true,args:[
  '--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--proxy-server=direct://',
  '--ignore-certificate-errors-spki-list='+spki,
  '--host-resolver-rules=MAP '+host+' 127.0.0.1:'+server.address().port+', MAP * ~NOTFOUND',
 ]});
 const context=await browser.newContext({viewport:{width:1350,height:860},serviceWorkers:'block'});
 await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 await context.addCookies([{name:'fixture-private',value:'site-test',url:origin,httpOnly:true,secure:true}]);
 const page=await context.newPage();
 const scriptErrors=[];
 page.on('pageerror',error=>scriptErrors.push(error.message));
 for(const path of ['/','/sobre','/clientes','/trabalhos','/produtos']){
  assert.equal((await page.goto(origin+path,{waitUntil:'domcontentloaded'}))?.status(),200);
  await page.getByRole('heading',{level:1}).waitFor({timeout:8000});
  assert.equal(page.url(),origin+path);
 }
 await page.getByText('Produto sintético de teste',{exact:true}).first().waitFor({timeout:8000});
 await page.setViewportSize({width:390,height:844});
 assert.equal((await page.goto(origin+'/trabalhos',{waitUntil:'domcontentloaded'}))?.status(),200);
 await page.getByText('Case sintético de teste',{exact:true}).filter({visible:true}).first().waitFor({timeout:8000});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 assert.equal((await page.goto(origin+'/contato'))?.status(),404);
 assert.equal((await page.goto(origin+'/quiz'))?.status(),404);
 await page.setViewportSize({width:1350,height:860});
 await page.goto(origin+'/');
 const before=observations.filter(item=>item.path==='/entrar').length;
 await Promise.all([page.waitForURL(origin+'/entrar',{waitUntil:'load'}),page.getByRole('link',{name:'Entrar',exact:true}).first().click()]);
 assert.equal(observations.filter(item=>item.path==='/entrar').length,before+1);
 assert.equal(await page.locator('body').innerText(),'Unowned fixture route');
 assert.deepEqual(scriptErrors,[]);
 const data=observations.filter(item=>item.path.startsWith('/api/v1/public/site/'));
 assert.ok(data.some(item=>item.path.endsWith('/catalog'))&&data.some(item=>item.path.endsWith('/portfolio')));
 assert.ok(data.every(item=>item.status===200&&item.cookie===undefined));
 process.stdout.write('NEXTOS_INSTITUTIONAL_BROWSER_LOCAL_OK\n');
}finally{
 await browser?.close();
 if(server)await new Promise(ok=>server.close(ok));
 await rm(directory,{recursive:true,force:true});
}
