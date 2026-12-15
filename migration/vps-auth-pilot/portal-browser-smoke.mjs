// Isolated browser QA, no Base44, production credentials or public URL.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPilotHandler } from './http.mjs';
import { createPilotPortal } from './portal.mjs';
import * as portalCrypto from '../../base44/shared/client-portal-security.ts';

const modulePath=process.env.PLAYWRIGHT_MODULE ?? 'playwright';
const {chromium}=await import(modulePath);
const dir=mkdtempSync(join(tmpdir(),'nextos-browser-'));
let browser,server;
try{
  const certPath=join(dir,'cert.pem'),keyPath=join(dir,'key.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',keyPath,'-out',certPath,
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
  const cert=readFileSync(certPath);
  const spki=createHash('sha256').update(new X509Certificate(cert).publicKey.export({format:'der',type:'spki'})).digest('base64');
  const secret=randomBytes(32).toString('hex'),oldPin=portalCrypto.generatePortalPin();
  let pin=portalCrypto.generatePortalPin();
  while(pin===oldPin) pin=portalCrypto.generatePortalPin();
  const current={clientId:'client-a',empresaId:'A',cycleId:'cycle-a',pinUpdatedAt:'v2',pinHash:await portalCrypto.hashPortalPin(pin,'client-a',secret)};
  const content=Buffer.from('%PDF-1.7\nNext OS test file');
  const portalSessions=new Map();
  const portal=createPilotPortal({secret,crypto:portalCrypto,admitPinAttempt:async()=>true,
    repository:{async activeScope(link){return link==='demo-a'?current:null;},async createSession(hash,link,scope){portalSessions.set(hash,{link,version:scope.pinUpdatedAt});return true;},
    async scopeForSession(hash,link){const stored=portalSessions.get(hash);const scope=await this.activeScope(link);return stored?.link===link&&stored.version===scope?.pinUpdatedAt?scope:null;},
    async revokeSession(hash){portalSessions.delete(hash);},
    async approvedClientPdf(scope){return scope.empresaId==='A'?content:null;}}});
  let handler;
  server=createServer({cert,key:readFileSync(keyPath)},(req,res)=>handler(req,res));
  await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
  const origin='https://127.0.0.1:'+server.address().port;
  handler=createPilotHandler({origin,portal,service:{},preview:true});
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:[`--ignore-certificate-errors-spki-list=${spki}`]});
  for(const mode of ['desktop','mobile']){
    const context=await browser.newContext({acceptDownloads:true,viewport:mode==='mobile'?{width:390,height:844}:{width:1280,height:960},
      isMobile:mode==='mobile',hasTouch:mode==='mobile'});
    const foreign=[]; await context.route('**/*',r=>{if(!r.request().url().startsWith(origin+'/')){foreign.push(r.request().url());return r.abort();}return r.continue();});
    const page=await context.newPage();
    await page.goto(origin+(mode==='mobile'?'/acompanhar/demo-a':'/portal?link=demo-a'));
    await page.getByRole('heading',{name:'Portal do Cliente'}).waitFor();
    await page.getByLabel('PIN de acesso').fill(oldPin);
    await page.getByRole('button',{name:'Entrar',exact:true}).click();
    await page.getByText('PIN não aceito ou acesso indisponível.').waitFor();
    await page.getByLabel('PIN de acesso').fill(pin);
    await page.getByRole('button',{name:'Entrar',exact:true}).click();
    const link=page.getByRole('link',{name:'Baixar roteiro do cliente'});
    await link.waitFor();
    await page.reload();
    await link.waitFor();
    const [download]=await Promise.all([page.waitForEvent('download'),link.click()]);
    assert.equal(download.suggestedFilename(),'roteiro-cliente.pdf');
    assert.deepEqual(readFileSync(await download.path()),content);
    await page.getByRole('button',{name:'Sair deste navegador'}).click();
    await page.getByText('Sessão encerrada neste navegador.').waitFor();
    await page.reload();
    await page.getByLabel('PIN de acesso').waitFor();
    assert.equal(await link.isVisible(),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(foreign,[]);
    await context.close();
    console.log('NEXTOS_PORTAL_BROWSER_PASS',mode);
  }
}finally{
  await browser?.close();
  if(server?.listening)await new Promise(r=>server.close(r));
  rmSync(dir,{force:true,recursive:true});
}
