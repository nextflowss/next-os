import assert from 'node:assert/strict';
import { test } from 'node:test';
import { request, createServer } from 'node:https';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createPilotHandler } from './http.mjs';
import { createPilotPortal } from './portal.mjs';
import { createSessionService, hashPassword } from './session.mjs';
import * as crypto from '../../base44/shared/client-portal-security.ts';

test('HTTPS: test PIN reissue, scoped attachment and separate staff cookie', async t => {
  const dir = mkdtempSync(join(tmpdir(),'nextos-tls-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const certPath=join(dir,'test-cert.pem'),keyPath=join(dir,'test-key.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',keyPath,'-out',certPath,
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
  const cert=readFileSync(certPath);
  let handler;
  const server=createServer({key:readFileSync(keyPath),cert},(req,res)=>handler(req,res));
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='https://127.0.0.1:'+server.address().port;
  const secret=randomBytes(32).toString('hex');
  const originalPin=crypto.generatePortalPin();
  let newPin=crypto.generatePortalPin();
  while(newPin===originalPin) newPin=crypto.generatePortalPin();
  const scope={clientId:'client-a',empresaId:'company-a',cycleId:'cycle-a',pinUpdatedAt:'v1',
    pinHash:await crypto.hashPortalPin(originalPin,'client-a',secret)};
  const other={clientId:'client-b',empresaId:'company-b',cycleId:'cycle-b',pinUpdatedAt:'v1',
    pinHash:await crypto.hashPortalPin(originalPin,'client-b',secret)};
  const files=Buffer.from('%PDF-1.7\nsynthetic file marker');
  const portalSessions=new Map();
  let storeUnavailable=false;
  const portal=createPilotPortal({secret,crypto,admitPinAttempt:async () => true /* fixture only */,repository:{
    async activeScope(link) {return link==='link-a'?{...scope}:link==='link-b'?{...other}:null;},
    async createSession(hash,link,scope){portalSessions.set(hash,{link,version:scope.pinUpdatedAt});return true;},
    async scopeForSession(hash,link){const stored=portalSessions.get(hash);const scope=await this.activeScope(link);return stored?.link===link&&stored.version===scope?.pinUpdatedAt?scope:null;},
    async revokeSession(hash){if(storeUnavailable)throw Error("store unavailable");portalSessions.delete(hash);},
    async approvedClientPdf(s) {return s.clientId==='client-a'?files:null;},
  }});
  const password='Synthetic-only staff login';
  const passwordHash=await hashPassword(password);
  const sessions=new Map();
  const service=await createSessionService({store:{
    async findIdentity(email){return email==='fixture@example.invalid'?{id:'user-a',enabled:true,passwordHash}:null;},
    async createSession(hash,id,expected,expires){if(id!=='user-a'||expected!==passwordHash)return false;sessions.set(hash,expires);return true;},
    async findAccess(hash,company,now){return sessions.get(hash)>now&&company==='company-a'?{userId:'user-a',companyId:company,role:'operations'}:null;},
    async revokeSession(hash){sessions.delete(hash);},
  }});
  handler=createPilotHandler({origin,portal,service});
  const get=(path,{method='GET',cookie,body,from=origin}={})=>new Promise((resolve,reject)=>{
    const req=request(origin+path,{method,ca:cert,headers:{Origin:from,...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})}},res=>{
      const all=[];res.on('data',c=>all.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(all)}));
    });
    req.on('error',reject);
    req.end(body?JSON.stringify(body):undefined);
  });
  const pin=(pin,link='link-a')=>get('/pilot/portal/pin',{method:'POST',body:{pin,link}});
  const read=(cookie,link='link-a')=>get('/pilot/portal/client.pdf?link='+link,{cookie});
  const cookieOf=r=>r.headers['set-cookie'][0].split(';')[0];
  const old=await pin(originalPin);
  assert.equal(old.status,200);
  assert.match(old.headers['set-cookie'][0],/Secure; HttpOnly; SameSite=Strict/);
  assert.equal((await read(cookieOf(old))).status,200);
  scope.pinUpdatedAt='v2'; scope.pinHash=await crypto.hashPortalPin(newPin,scope.clientId,secret);
  assert.equal((await pin(originalPin)).status,403);
  assert.equal((await read(cookieOf(old))).status,403);
  const fresh=await pin(newPin);
  assert.equal(fresh.status,200);
  const pdf=await read(cookieOf(fresh));
  assert.equal(pdf.headers['content-type'],'application/pdf');
  assert.deepEqual(pdf.body,files);
  assert.equal((await read(cookieOf(fresh),'link-b')).status,403);
  assert.equal((await get('/pilot/portal/production.pdf?link=link-a',{cookie:cookieOf(fresh)})).status,404);
  assert.equal((await get('/pilot/access?company=company-a',{cookie:cookieOf(fresh)})).status,403);
  const leave=()=>get('/pilot/portal/leave',{method:'POST',cookie:cookieOf(fresh)});
  storeUnavailable=true;
  const failedLeave=await leave();
  assert.equal(failedLeave.status,500);
  assert.equal(failedLeave.headers['set-cookie'],undefined);
  storeUnavailable=false;
  assert.equal((await leave()).status,200);
  assert.equal((await read(cookieOf(fresh))).status,403);

  const staff=await get('/pilot/sign-in',{method:'POST',body:{email:'fixture@example.invalid',password}});
  assert.equal(staff.status,200);
  assert.equal((await get('/pilot/access?company=company-a',{cookie:cookieOf(staff)})).status,200);
  assert.equal((await get('/pilot/access?company=company-b',{cookie:cookieOf(staff)})).status,403);
  assert.equal((await read(cookieOf(staff))).status,403);
  assert.equal((await get('/pilot/sign-out',{method:'POST',cookie:cookieOf(staff),from:'https://example.invalid'})).status,403);
  assert.equal((await get('/pilot/sign-out',{method:'POST',cookie:cookieOf(staff)})).status,200);
  assert.equal((await get('/pilot/access?company=company-a',{cookie:cookieOf(staff)})).status,403);
});
