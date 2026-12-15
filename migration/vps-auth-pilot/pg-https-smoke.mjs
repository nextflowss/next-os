// QA only. All inputs are generated fixtures, and the database must be disposable.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { createServer, request } from 'node:https';
import { createServer as reserveTCP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPilotHandler } from './http.mjs';
import { createPilotPortal } from './portal.mjs';
import {createIdentifierLogin,derivedPortalLink,identifierDigest,lookupIdentifierStatement} from './identifier.mjs';
import {derivePortalEntitlement} from './entitlement.mjs';
import {portalDateKey} from '../../base44/shared/client-portal-scope.ts';
import { postgresPortal, statements } from './portal-postgres.mjs';
import { hashPortalPin, verifyPortalPin, issuePortalSession, verifyPortalSession } from '../../base44/shared/client-portal-security.ts';

const container=process.env.NEXTOS_QA_CONTAINER;
if (!/^nextos-portal-https-qa-[0-9]+$/.test(container ?? '')) throw Error('Use a disposable QA container');
const psql=(sql,{engine='nextos_qa_owner',vars=[]}={})=>execFileSync('docker',
  ['exec','-i',container,'psql','-XqAt','-v','ON_ERROR_STOP=1','-h','/tmp','-U',engine,'-d','postgres',...vars.flatMap((v,i)=>['-v',`v${i}=${v}`])],
  {input:sql,encoding:'utf8',timeout:10000}).trim();
const pool={async query(sql,params){
  if (sql!==lookupIdentifierStatement&&!Object.values(statements).includes(sql)) throw Error('Only named pilot statements are supported');
  const args=params.map((v,i)=>v===null?'NULL':`:'v${i}'`).join(',');
  return {rows:JSON.parse(psql(`PREPARE pilot AS WITH r AS (${sql}) SELECT COALESCE(json_agg(r),'[]'::json) FROM r;\nEXECUTE pilot(${args});\n`,
    {engine:'nextos_qa_portal',vars:params}))};
}};
const root=mkdtempSync(join(tmpdir(),'nextos-pg-https-'));
const keyPath=join(root,'key.pem'),certPath=join(root,'cert.pem');
const loginKey=randomBytes(32), nonceA=randomUUID(), nonceB=randomUUID();
const link=derivedPortalLink(loginKey,nonceA),other=derivedPortalLink(loginKey,nonceB);
const ids=['qa-user@example.invalid','001.002.003-00','00.001.002/0003-00','qa-duplicate@example.invalid','QA.A01.B02/0003-00','qa-project@example.invalid'];
const digest=v=>createHash('sha256').update(v).digest('hex');
const secret=randomBytes(32).toString('hex');
const firstPin=String(1000+randomBytes(2).readUInt16BE()%9000);
const secondPin=String(1000+(Number(firstPin)-1000+1)%9000);
const firstHash=await hashPortalPin(firstPin,'client-a',secret);
const firstHashB=await hashPortalPin(firstPin,'client-b',secret);
const secondHash=await hashPortalPin(secondPin,'client-a',secret);
let server, browser, proxyContainer;
function fixturePDF(label){
  if(!/^[A-Z0-9 -]+$/.test(label)) throw Error('QA marker only');
  const drawing='BT /F1 24 Tf 40 120 Td ('+label+') Tj ET\n';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 180] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+Buffer.byteLength(drawing)+' >>\nstream\n'+drawing+'endstream'];
  let pdf='%PDF-1.4\n'; const offsets=[];
  objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
  const xref=Buffer.byteLength(pdf);
  return Buffer.from(pdf+'xref\n0 6\n0000000000 65535 f \n'+offsets.map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
}
try{
  const today=portalDateKey();
  const owner={empresa_id:'B',cliente_id:'client-b'};
  const projectWindow=await derivePortalEntitlement({type:'project',companyId:'B',clientId:'client-b',
    item:{...owner,id:'shared-id',contrato_id:'qa-contract',data_inicio:today},
    contract:{...owner,id:'qa-contract',status_contrato:'encerrado',tipo_valor:'total'}});
  assert.ok(projectWindow);
  psql('CREATE ROLE nextos_qa_portal LOGIN;');
  psql(readFileSync(new URL('./portal-schema.sql',import.meta.url),'utf8'));
  psql(`GRANT USAGE ON SCHEMA nextos_portal_pilot TO nextos_qa_portal;
  GRANT SELECT ON nextos_portal_pilot.eligible_link,nextos_portal_pilot.file_binding,nextos_portal_pilot.login_identifier,nextos_portal_pilot.contract_snapshot,nextos_portal_pilot.contract_receipt TO nextos_qa_portal;
  GRANT SELECT,INSERT,UPDATE ON nextos_portal_pilot.pin_attempt TO nextos_qa_portal;
 GRANT SELECT,INSERT,DELETE ON nextos_portal_pilot.portal_session TO nextos_qa_portal;
  INSERT INTO nextos_portal_pilot.access_link(link_hash,company_id,client_id,scope_type,scope_id,pin_hash,expires_at,enabled,access_starts_on,access_ends_on,contract_state)
    VALUES (:'v0','A','client-a','cycle','shared-id',:'v2',now()+interval '1 hour',true,:'v12',NULL,'ativo'),(:'v1','B','client-b','project','shared-id',:'v3',now()+interval '1 hour',true,:'v12',:'v13','encerrado');
  INSERT INTO nextos_portal_pilot.file_binding VALUES
    (:'v0','A','client-a','cycle','shared-id','client','qa-client-a',true),(:'v0','A','client-a','cycle','shared-id','production','qa-production-a',true),
    (:'v1','B','client-b','project','shared-id','client','qa-client-b',true);
  INSERT INTO nextos_portal_pilot.contract_snapshot VALUES
    ('qa-doc-a',:'v0','A','client-a','cycle','shared-id','1',repeat('a',64),'issued','qa-contract-a'),
    ('qa-doc-old',:'v0','A','client-a','cycle','shared-id','0',repeat('b',64),'superseded','qa-contract-old'),
    ('qa-doc-b',:'v1','B','client-b','project','shared-id','2',repeat('c',64),'issued','qa-contract-b');
  INSERT INTO nextos_portal_pilot.contract_receipt VALUES
    ('qa-doc-a','1',repeat('a',64),'qa-receipt-a',now(),'qa-receipt-a'),
    ('qa-doc-old','0',repeat('b',64),'qa-receipt-old',now(),'qa-receipt-old');
  INSERT INTO nextos_portal_pilot.login_identifier VALUES
    (:'v4',:'v8',:'v0','A','client-a','cycle','shared-id'),
    (:'v5',:'v8',:'v0','A','client-a','cycle','shared-id'),
    (:'v6',:'v8',:'v0','A','client-a','cycle','shared-id'),
    (:'v7',:'v8',:'v0','A','client-a','cycle','shared-id'),
    (:'v7',:'v9',:'v1','B','client-b','project','shared-id'),
    (:'v10',:'v8',:'v0','A','client-a','cycle','shared-id'),
    (:'v11',:'v9',:'v1','B','client-b','project','shared-id');
  `,{vars:[digest(link),digest(other),firstHash,firstHashB,...ids.slice(0,4).map(x=>identifierDigest(loginKey,x)),nonceA,nonceB,identifierDigest(loginKey,ids[4]),identifierDigest(loginKey,ids[5]),today,projectWindow.endsOn]});
  assert.throws(()=>psql(`UPDATE nextos_portal_pilot.file_binding SET scope_type='cycle'
    WHERE link_hash=:'v0';`,{vars:[digest(other)]}), /file_binding.*fkey/s);
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',keyPath,'-out',certPath,
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1,DNS:nextos-upstream.test'],{stdio:'ignore'});
  const cert=readFileSync(certPath);
  const fixture=fixturePDF('QA CLIENT A');
  writeFileSync(join(root,'qa-client-a.pdf'),fixture,{mode:0o600});
  writeFileSync(join(root,'qa-production-a.pdf'),fixturePDF('QA PRODUCTION A'),{mode:0o600});
  const secondFile=fixturePDF('QA CLIENT B');
  writeFileSync(join(root,'qa-client-b.pdf'),secondFile,{mode:0o600});
  const contractPdfA=fixturePDF('QA CONTRACT VERSION 1');
  const contractPdfB=fixturePDF('QA CONTRACT VERSION 2');
  const receiptPdfA=fixturePDF('QA RECEIPT FOR VERSION 1');
  writeFileSync(join(root,'qa-contract-a.pdf'),contractPdfA,{mode:0o600});
  writeFileSync(join(root,'qa-contract-b.pdf'),contractPdfB,{mode:0o600});
  writeFileSync(join(root,'qa-receipt-a.pdf'),receiptPdfA,{mode:0o600});
  let handler;
  server=createServer({cert,key:readFileSync(keyPath)},(req,res)=>handler(req,res));
  await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
  const upstream='https://127.0.0.1:'+server.address().port;
  let origin=upstream;
  if (process.env.NEXTOS_QA_TRAEFIK === '1'){
    const reservation=reserveTCP();
    await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
    const edgePort=reservation.address().port;
    await new Promise(resolve=>reservation.close(resolve));
    origin='https://127.0.0.1:'+edgePort;
    // This JSON-shaped YAML is loaded by both tested Traefik versions.
    const service=transport=>({loadBalancer:{servers:[{url:upstream}],passHostHeader:true,serversTransport:transport}});
    const transport=name=>({serverName:name,rootCAs:['/qa/cert.pem']});
    const hostRule='Host(`127.0.0.1`)';
    writeFileSync(join(root,'traefik.yml'),JSON.stringify({
      tls:{certificates:[{certFile:'/qa/cert.pem',keyFile:'/qa/key.pem'}],stores:{default:{defaultCertificate:{certFile:'/qa/cert.pem',keyFile:'/qa/key.pem'}}}},
      http:{
        routers:{
          portal:{rule:hostRule,service:'portal',entryPoints:['qa'],tls:{}},
          'qa-bad-sni':{rule:hostRule+' && Path(`/_qa_bad_sni`)',priority:100,service:'bad',entryPoints:['qa'],tls:{}}
        },
        services:{portal:service('trusted'),bad:service('wrong-name')},
        serversTransports:{trusted:transport('nextos-upstream.test'),'wrong-name':transport('mismatch-upstream.test')}
      }
    }),{mode:0o600});
    proxyContainer=container.replace('https','proxy');
    execFileSync('docker',['run','-d','--rm','--name',proxyContainer,'--network','host','-v',root+':/qa:ro',
      'traefik:v3.4.5','--entrypoints.qa.address=127.0.0.1:'+edgePort,'--providers.file.filename=/qa/traefik.yml','--log.level=ERROR'],
      {stdio:['ignore','ignore','inherit'],timeout:120000});
  }

  const adapter=postgresPortal(pool,async objectId=>{
    assert.ok(['qa-client-a','qa-client-b','qa-contract-a','qa-contract-b','qa-receipt-a'].includes(objectId));
    return readFileSync(join(root,objectId+'.pdf'));
  });
  const dist=process.env.NEXTOS_QA_REACT_DIST;
  const reactAssets=dist?new Map([['/index.html',['text/html',readFileSync(join(dist,'index.html'))]]]):undefined;
  if(reactAssets){
    for(const asset of readdirSync(join(dist,'assets'))){
      if(!/^[a-zA-Z0-9_-]+\.(js|css)$/.test(asset))throw Error('Unexpected pilot asset');
      reactAssets.set('/assets/'+asset,[asset.endsWith('.js')?'text/javascript':'text/css',readFileSync(join(dist,'assets',asset))]);
    }
  }
  handler=createPilotHandler({origin,reactAssets,identifierLogin:createIdentifierLogin(pool,loginKey),preview:Boolean(process.env.NEXTOS_QA_BROWSER_WS),service:{},portal:createPilotPortal({...adapter,secret,crypto:{hashPortalPin,verifyPortalPin,issuePortalSession,verifyPortalSession}})});
  const req=(path,{pin,cookie}={})=>new Promise((ok,err)=>{
    const r=request(origin+path,{method:pin?'POST':'GET',ca:cert,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(pin?{'Content-Type':'application/json'}:{})}},res=>{
      const out=[];res.on('data',c=>out.push(c));res.on('end',()=>ok({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(out)}));
    });r.on('error',err);r.end(pin?JSON.stringify({pin,link}):undefined);
  });
  const pin=v=>req('/pilot/portal/pin',{pin:v}), get=(cookie,l=link)=>req('/pilot/portal/client.pdf?link='+l,{cookie});
  const cookie=r=>r.headers['set-cookie'][0].split(';')[0];
  if(proxyContainer){
    let ready=false;
    for(let i=0;i<40;i++){
      try{ if((await req('/pilot/portal/access?link='+link)).status===403){ready=true;break;} }catch{}
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    assert.equal(ready,true,'Private proxy never became available');
    const wrong=await req('/_qa_bad_sni');
    assert.ok([500,502].includes(wrong.status),'The proxy must refuse a backend certificate with incorrect SNI');
  }
  const first=await pin(firstPin);
  assert.equal(first.status,200);
  assert.deepEqual((await get(cookie(first))).bytes,fixture);
  assert.equal((await get(cookie(first),other)).status,403);
  assert.equal((await req('/pilot/portal/production.pdf?link='+link,{cookie:cookie(first)})).status,404);
  psql("UPDATE nextos_portal_pilot.access_link SET pin_hash=:'v0' WHERE link_hash=:'v1';",{vars:[secondHash,digest(link)]});
  assert.equal((await get(cookie(first))).status,403);
  assert.equal((await pin(firstPin)).status,403);
  const next=await pin(secondPin);
  assert.equal(next.status,200);
  assert.deepEqual((await get(cookie(next))).bytes,fixture);
  assert.equal((await pin(secondPin)).status,200);
  assert.equal((await pin(secondPin)).status,200);
  assert.equal((await pin(secondPin)).status,403);
  console.log('NEXTOS_PORTAL_HTTPS_POSTGRES_OK');
  psql('TRUNCATE nextos_portal_pilot.pin_attempt;');
  const loginById=(identifier,pin,query='')=>new Promise((ok,err)=>{
    const x=request(origin+'/pilot/portal/pin'+query,{method:'POST',ca:cert,headers:{Origin:origin,'Content-Type':'application/json'}},res=>{
      const chunks=[];res.on('data',s=>chunks.push(s));res.on('end',()=>ok({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
    });x.on('error',err);x.end(JSON.stringify({identifier,pin}));
  });
  const ambiguous=await loginById(ids[3],secondPin);
  const unknown=await loginById('qa-unknown@example.invalid',secondPin);
  assert.equal(ambiguous.status,403);assert.equal(unknown.status,403);
  assert.deepEqual(ambiguous.bytes,unknown.bytes);
  const invalid=await loginById(ids[0],firstPin); assert.equal(invalid.status,403);
  for(const form of [' QA-USER@example.invalid ',ids[1],ids[2],'qaA01b02000300']){
    const logged=await loginById(form,secondPin);
    assert.equal(logged.status,200);
    assert.ok(!logged.bytes.includes(Buffer.from(link)));
    const session=logged.headers['set-cookie'].map(x=>x.split(';')[0]).join('; ');
    assert.deepEqual((await req('/pilot/portal/client.pdf',{cookie:session})).bytes,fixture);
    assert.equal((await get(session,other)).status,403);
  }
  console.log('NEXTOS_IDENTIFIER_HTTPS_POSTGRES_PASS email cpf cnpj-numeric cnpj-alphanumeric ambiguous-denied');
  const project=await loginById(ids[5],firstPin);
  assert.equal(project.status,200);
  const projectCookies=project.headers['set-cookie'].map(x=>x.split(';')[0]).join('; ');
  assert.deepEqual((await req('/pilot/portal/client.pdf',{cookie:projectCookies})).bytes,secondFile);
  assert.equal((await get(projectCookies,link)).status,403);
  const changeProject=(expires)=>psql(`UPDATE nextos_portal_pilot.access_link
    SET expires_at=now()+interval '${expires}' WHERE link_hash=:'v0';`,{vars:[digest(other)]});
  changeProject('-1 second');
  assert.equal((await req('/pilot/portal/client.pdf',{cookie:projectCookies})).status,403);
  assert.equal((await loginById(ids[5],firstPin)).status,403);
  changeProject('1 hour');
  assert.equal((await req('/pilot/portal/client.pdf',{cookie:projectCookies})).status,403);
  console.log('NEXTOS_PROJECT_ONLY_HTTPS_POSTGRES_PASS identifier typed-scope expired revoked-session');
  psql('TRUNCATE nextos_portal_pilot.pin_attempt;');
  const setCycleState=state=>psql(`UPDATE nextos_portal_pilot.access_link SET contract_state=:'v1' WHERE link_hash=:'v0';`,
    {vars:[digest(link),state]});
  const liveCycle=await loginById(ids[0],secondPin);
  assert.equal(liveCycle.status,200);
  const cycleCookies=liveCycle.headers['set-cookie'].map(x=>x.split(';')[0]).join('; ');
  setCycleState('encerrado');
  assert.equal((await req('/pilot/portal/client.pdf',{cookie:cycleCookies})).status,403);
  assert.equal((await loginById(ids[0],secondPin)).status,403);
  setCycleState('ativo');
  assert.equal((await req('/pilot/portal/client.pdf',{cookie:cycleCookies})).status,403);
  const localDay="(now() AT TIME ZONE 'America/Fortaleza')::date";
  const expireProjectDay=(offset)=>psql(`UPDATE nextos_portal_pilot.access_link SET access_starts_on=${localDay}-30,
    access_ends_on=${localDay}+(${offset}) WHERE link_hash=:'v0';`,{vars:[digest(other)]});
  expireProjectDay(-1);
  assert.equal((await loginById(ids[5],firstPin)).status,403);
  expireProjectDay(0);
  assert.equal((await loginById(ids[5],firstPin)).status,200);
  console.log('NEXTOS_CONTRACT_WINDOW_PASS project-end-inclusive expired active-cycle-only stale-session-denied');
  psql('TRUNCATE nextos_portal_pilot.pin_attempt;');
  assert.equal((await req('/pilot/portal/access?c=shared-id')).status,403);
  const linked=await loginById(ids[0],secondPin,'?c=shared-id');
  assert.equal(linked.status,200);
  const linkedCookies=linked.headers['set-cookie'].map(x=>x.split(';')[0]).join('; ');
  assert.deepEqual((await req('/pilot/portal/client.pdf?c=shared-id',{cookie:linkedCookies})).bytes,fixture);
  assert.equal((await req('/pilot/portal/client.pdf?c=wrong-cycle',{cookie:linkedCookies})).status,403);
  const wrongCycle=await loginById(ids[0],secondPin,'?c=wrong-cycle');
  assert.equal(wrongCycle.status,403);
  assert.equal(wrongCycle.headers['set-cookie'],undefined);
  assert.equal((await loginById(ids[0],secondPin,'?c=shared-id&c=shared-id')).status,403);
  assert.equal((await loginById(ids[3],secondPin,'?c=shared-id')).status,403);
  assert.equal((await loginById(ids[5],firstPin,'?c=shared-id')).status,403);
  console.log('NEXTOS_LEGACY_WHATSAPP_CYCLE_PASS bound-after-pin reload-scope-only different-scope-denied');
  const contractUrl='/pilot/portal/contract';
  const receiptUrl='/pilot/portal/receipt.pdf';
  assert.equal((await req(contractUrl)).status,404);
  assert.deepEqual(JSON.parse((await req(contractUrl+'?c=shared-id',{cookie:linkedCookies})).bytes),
    {documentId:'qa-doc-a',version:'1',accepted:true,receiptAvailable:true});
  assert.deepEqual((await req(contractUrl+'.pdf?document=qa-doc-a',{cookie:linkedCookies})).bytes,contractPdfA);
  assert.deepEqual((await req(receiptUrl+'?document=qa-doc-a',{cookie:linkedCookies})).bytes,receiptPdfA);
  assert.equal((await req(contractUrl+'.pdf?document=qa-doc-b',{cookie:linkedCookies})).status,404);
  assert.equal((await req(receiptUrl+'?document=qa-doc-old',{cookie:linkedCookies})).status,404);
  assert.equal((await req(receiptUrl+'?document=qa-doc-a&c=wrong-cycle',{cookie:linkedCookies})).status,404);
  const newProject=await loginById(ids[5],firstPin);
  const newProjectCookies=newProject.headers['set-cookie'].map(x=>x.split(';')[0]).join('; ');
  assert.deepEqual(JSON.parse((await req(contractUrl,{cookie:newProjectCookies})).bytes),
    {documentId:'qa-doc-b',version:'2',accepted:false,receiptAvailable:false});
  assert.equal((await req(receiptUrl+'?document=qa-doc-a',{cookie:newProjectCookies})).status,404);
  assert.equal((await req(receiptUrl+'?document=qa-doc-b',{cookie:newProjectCookies})).status,404);
  console.log('NEXTOS_CONTRACT_READ_PASS exact-version accepted read-only pending cross-tenant-denied');
  if(proxyContainer) console.log('NEXTOS_TRAEFIK_TLS_VERIFIED_BACKEND_AND_BAD_SNI_DENIED');
  if(process.env.NEXTOS_QA_BROWSER_WS){
    assert.match(process.env.NEXTOS_QA_BROWSER_WS,/^ws:\/\/127\.0\.0\.1:\d+\/$/);
    const {chromium}=await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
    browser=await chromium.connect(process.env.NEXTOS_QA_BROWSER_WS);
    const views=[['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]];
    for(const [mode,viewport] of views){
      psql('TRUNCATE nextos_portal_pilot.pin_attempt;');
      for(const [path,target,validPin,bytes,identifier] of [
        ['/portal?link=',link,secondPin,fixture], ['/acompanhar/',other,firstPin,secondFile],
        ...(reactAssets?[['/portal',link,secondPin,fixture,ids[0]],['/portal',other,firstPin,secondFile,ids[5]],['/portal?c=shared-id',link,secondPin,fixture,ids[0]]]:[])
      ]){
        const context=await browser.newContext({viewport,isMobile:mode==='mobile',hasTouch:mode==='mobile',
          ignoreHTTPSErrors:true,acceptDownloads:true});
        await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
        const page=await context.newPage();
        await page.goto(origin+path+(identifier?'':target));
        if(identifier) await page.getByLabel('E-mail, CPF ou CNPJ').fill(identifier);
        await page.getByLabel('PIN de acesso').fill(validPin);
        await page.getByRole('button',{name:'Entrar',exact:true}).click();
        const file=page.getByRole('link',{name:'Baixar roteiro do cliente'});
        await file.waitFor({timeout:10000});
        await page.reload(); await file.waitFor({timeout:10000});
        const [download]=await Promise.all([page.waitForEvent('download'),file.click()]);
        const chunks=[]; for await(const chunk of await download.createReadStream()) chunks.push(chunk);
        assert.deepEqual(Buffer.concat(chunks),bytes);
        if(reactAssets){
          const isA=target===link;
          await page.getByText(isA?'Aceite registrado nesta versão.':'Esta versão ainda não tem aceite.').waitFor();
          const contract=page.getByRole('link',{name:'Baixar contrato',exact:true});
          const [contractDownload]=await Promise.all([page.waitForEvent('download'),contract.click()]);
          const contractChunks=[];for await(const chunk of await contractDownload.createReadStream())contractChunks.push(chunk);
          assert.deepEqual(Buffer.concat(contractChunks),isA?contractPdfA:contractPdfB);
          const receipt=page.getByRole('link',{name:'Baixar comprovante de aceite'});
          if(isA){
            const [receiptDownload]=await Promise.all([page.waitForEvent('download'),receipt.click()]);
            const receiptChunks=[];for await(const chunk of await receiptDownload.createReadStream())receiptChunks.push(chunk);
            assert.deepEqual(Buffer.concat(receiptChunks),receiptPdfA);
          }else assert.equal(await receipt.count(),0);
          assert.equal(await page.getByRole('button',{name:/aceitar/i}).count(),0);
          console.log('NEXTOS_REACT_CONTRACT_READ_PASS',mode,isA?'accepted':'pending');
        }
        const otherLink=target===link?other:link;
        const wrong=await context.request.get(origin+'/pilot/portal/client.pdf?link='+otherLink,{ignoreHTTPSErrors:true});
        assert.equal(wrong.status(),403);
        if(path.includes('?c=')){
          await page.goto(origin+'/portal?c=wrong-cycle');
          await page.getByLabel('PIN de acesso').waitFor();
          assert.equal(await file.isVisible(),false);
          await page.getByLabel('E-mail, CPF ou CNPJ').fill(identifier);
          await page.getByLabel('PIN de acesso').fill(validPin);
          await page.getByRole('button',{name:'Entrar',exact:true}).click();
          await page.getByText('Dados não aceitos ou acesso indisponível.').waitFor();
          assert.equal(await file.isVisible(),false);
          await page.goto(origin+path);
          await file.waitFor();
        }
        await page.getByRole('button',{name:'Sair deste navegador'}).click();
        await page.getByText('Sessão encerrada neste navegador.').waitFor();
        await page.reload(); await page.getByLabel('PIN de acesso').waitFor();
        assert.equal(await file.isVisible(),false);
        await context.close();
        console.log(reactAssets?'NEXTOS_REACT_POSTGRES_PDF_PASS':'NEXTOS_BROWSER_POSTGRES_PDF_PASS',mode,path.includes('?c=')?'whatsapp-cycle':identifier?(target===other?'project-identifier':'identifier'):path.startsWith('/portal')?'portal':'legacy');
      }
    }
  }
}finally{
  await browser?.close();
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  if(proxyContainer){try{execFileSync('docker',['rm','-f',proxyContainer],{stdio:'ignore',timeout:10000});}catch{}}
  rmSync(root,{recursive:true,force:true});
}
