import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer,request} from 'node:https';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {hashPassword} from './session.mjs';
import {createStaffRuntime,postgresStaffLimiter,consumeStatement} from './staff-runtime.mjs';
const password='Fixture-only-long-password';
async function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'nextos-staff-tls-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem')],{stdio:'ignore'});
 const key=readFileSync(join(dir,'key.pem')),cert=readFileSync(join(dir,'cert.pem'));
 let handle,clock=Date.now(),auditAvailable=true,member=true;
 const identity={id:'staff-a',enabled:true,passwordHash:await hashPassword(password),version:1};
 const sessions=new Map(),events=[],attempts=new Map();
 const store={async findIdentity(email){return email==='staff@example.invalid'?identity:null;},
 async createSession(hash,id,expected,expires){if(!identity.enabled||id!==identity.id||expected!==identity.passwordHash)return false;sessions.set(hash,{expires,version:identity.version});return true;},
 async findAccess(hash,company,now){const r=sessions.get(hash);return r&&r.expires>now&&identity.enabled&&r.version===identity.version&&member&&company==='A'?{userId:identity.id,companyId:company,role:'operations'}:null;},
 async revokeSession(hash){sessions.delete(hash);}};
 const server=createServer({key,cert},(req,res)=>handle(req,res,(_req,r)=>{r.writeHead(404);r.end();}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='https://127.0.0.1:'+server.address().port;
 handle=await createStaffRuntime({origin,store,auditKey:Buffer.alloc(32,1),limiterKey:Buffer.alloc(32,2),now:()=>clock,
 append:async e=>{if(!auditAvailable)throw Error('audit unavailable');events.push(e);},consume:async h=>{const n=(attempts.get(h)??0)+1;attempts.set(h,n);return n<=5;}});
 const call=(path,{body,cookie,method=body?'POST':'GET',headers={}}={})=>new Promise((resolve,reject)=>{
   const r=request(origin+path,{ca:cert,method,headers:{Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...headers}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:JSON.parse(Buffer.concat(chunks).toString()||'null')}));});r.on('error',reject);r.end(body?JSON.stringify(body):undefined);
 });
 const login=(body={email:'staff@example.invalid',password},extra={})=>call('/pilot/staff/login',{body,...extra});
 const access=(cookie,company='A')=>call('/pilot/staff/access?company='+company,{cookie});
 const cookie=r=>r.headers['set-cookie'][0].split(';')[0];
 return {origin,call,login,access,cookie,events,attempts,sessions,identity,advance:ms=>clock+=ms,drop:()=>member=false,failAudit:()=>auditAvailable=false};
}
test('TLS staff login without PIN, cookie, role scope, logout and audit minimization',async t=>{
 const a=await setup(t),r=await a.login();assert.equal(r.status,200);assert.deepEqual(r.body,{authenticated:true});
 const cookie=a.cookie(r),raw=cookie.split('=')[1],flags=r.headers['set-cookie'][0];
 for(const f of ['Secure','HttpOnly','SameSite=Strict','Max-Age=28800'])assert.ok(flags.includes(f));
 assert.equal(a.sessions.has(raw),false);assert.equal(a.sessions.has(createHash('sha256').update(raw).digest('hex')),true);
 const access=await a.access(cookie);assert.equal(access.status,200);assert.deepEqual(access.body,{companyId:'A',role:'operations'});
 assert.equal((await a.access(cookie,'B')).status,403);assert.equal((await a.access(cookie+'; '+cookie)).status,403);
 assert.equal((await a.access(cookie,'A&company=B')).status,400);
 assert.equal((await a.call('/pilot/staff/logout',{method:'POST',cookie})).status,200);
 assert.equal((await a.access(cookie)).status,403);
 for(const x of [raw,password,'staff@example.invalid','staff-a'])assert.ok(!JSON.stringify(a.events).includes(x));
 assert.ok([...a.attempts.keys()].every(v=>/^[a-f0-9]{64}$/.test(v)));
});
test('unknown account, incorrect credentials, origin, throttling, no caller role',async t=>{
 const a=await setup(t);
 assert.equal((await a.login(undefined,{headers:{Origin:'https://foreign.example.invalid'}})).status,403);
 assert.equal((await a.login({email:'staff@example.invalid',password,role:'admin'})).status,400);
 const unknown=await a.login({email:'unknown@example.invalid',password});
 const wrong=await a.login({email:'staff@example.invalid',password:'Incorrect-long-password'});
 assert.equal(unknown.status,401);assert.deepEqual(unknown.body,wrong.body);
 for(let i=0;i<4;i++)assert.equal((await a.login({email:'STAFF@example.invalid',password:'Incorrect-long-password'})).status,401);
 assert.equal((await a.login()).status,429);
});
test('audit unavailable revokes new token and blocks access; expiry and membership checked',async t=>{
 const a=await setup(t);const first=a.cookie(await a.login());a.advance(28800000);
 assert.equal((await a.access(first)).status,403);const second=a.cookie(await a.login());a.drop();assert.equal((await a.access(second)).status,403);
 a.failAudit();const count=a.sessions.size;const r=await a.login();assert.equal(r.status,503);assert.equal(r.headers['set-cookie'],undefined);assert.equal(a.sessions.size,count);
});
test('limiter requires parameterized digest and explicit boolean grant',async()=>{
 const calls=[];let admitted=true;const limit=postgresStaffLimiter({async query(...a){calls.push(a);return {rows:[{admitted}]};}});
 assert.equal(await limit('a'.repeat(64)),true);admitted=false;assert.equal(await limit('a'.repeat(64)),false);
 await assert.rejects(limit('raw@example.invalid'));assert.equal(calls[0][0],consumeStatement);assert.deepEqual(calls[0][1],['a'.repeat(64)]);
 assert.match(consumeStatement,/ON CONFLICT\(singleton\)/);assert.match(consumeStatement,/ON CONFLICT\(account_ref\)/);
});
