// QA only, using a disposable PGlite 0.6.3 database. No production credentials.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer,request} from 'node:https';
import {runInNewContext} from 'node:vm';
import {createStaffWeb} from './staff-web.mjs';
import {PGlite} from '@electric-sql/pglite';
import {hashPassword} from './session.mjs';
import {postgresStore} from './postgres.mjs';
import {postgresAuditAppend} from './privacy-audit.mjs';
import {createStaffRuntime,postgresStaffLimiter} from './staff-runtime.mjs';

const dir=await mkdtemp(join(tmpdir(),'nextos-db-tls-'));
const db=new PGlite(join(dir,'pg'));
const pw=randomBytes(24).toString('hex'), email='staff-qa@example.invalid';
const q=async (...args)=>{const r=await db.query(...args); return {...r,rowCount:r.affectedRows??r.rows.length};};
let server;
try {
 for (const f of ['schema','privacy-schema','staff-federated-schema','staff-limiter-schema']) await db.exec(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
 await q('INSERT INTO nextos_auth.identity (id,email,password_hash,enabled) VALUES ($1,$2,$3,true)', ['qa-staff',email,await hashPassword(pw)]);
 await q("INSERT INTO nextos_auth.membership VALUES ('qa-staff','QA-A','operations',true)");
 const key=join(dir,'key.pem'), crt=join(dir,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=nextflowss.com','-addext','subjectAltName=DNS:nextflowss.com','-keyout',key,'-out',crt],{stdio:'ignore'});
 const cert=await readFile(crt);
 let handler;
 server=createServer({key:await readFile(key),cert},(req,res)=>handler(req,res,(_,r)=>{r.writeHead(404);r.end();}));
 await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
 const port=server.address().port, origin='https://nextflowss.com:'+port;
 const runtime=await createStaffRuntime({origin,store:postgresStore({query:q}),append:postgresAuditAppend({query:q}),consume:postgresStaffLimiter({query:q}),auditKey:randomBytes(32),limiterKey:randomBytes(32)});
 handler=createStaffWeb({origin,runtime});
 const call=(path,{body,cookie,method=body?'POST':'GET'}={})=>new Promise((ok,fail)=>{
   const r=request({hostname:'127.0.0.1',port,path,servername:'nextflowss.com',agent:false,ca:cert,method,headers:{Host:'nextflowss.com:'+port,Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})}},resp=>{
     const data=[];resp.on('data',c=>data.push(c));resp.on('end',()=>ok({status:resp.statusCode,headers:resp.headers,body:resp.headers['content-type']?.startsWith('application/json')?JSON.parse(Buffer.concat(data).toString()||'null'):Buffer.concat(data).toString()}));
   });r.on('error',fail);r.end(body?JSON.stringify(body):undefined);
 });
 const page=await call('/entrar');
 assert.equal(page.status,200);
 assert.match(page.body,/Entrar no Next OS/);
 assert.match(page.body,/type="password"/);
 assert.doesNotMatch(page.body,/PIN|base44/i);
 assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
 assert.equal(page.headers['cache-control'],'no-store');
 assert.equal((await call('/entrar/estilo.css')).status,200);
 assert.equal((await call('/entrar',{method:'POST'})).status,405);
 const script=await call('/entrar/sessao.js');
 assert.equal(script.status,200);
 const ids=['acesso','sessao','empresa','mensagem','email','senha','codigo','sair'];
 const nodes=Object.fromEntries(ids.map(id=>[id,{value:'',textContent:'',events:{},hidden:true,
   addEventListener(name,fn){this.events[name]=fn;},focus(){}}]));
 let cookie;
 const btn={disabled:false};
 runInNewContext(script.body,{
   document:{getElementById:id=>nodes[id],querySelectorAll:()=>[btn]},
   async fetch(path,opts){
     assert.ok(path.startsWith('/pilot/staff/'));
     assert.equal(opts.credentials,'same-origin');
     const r=await call(path,{method:opts.method,body:opts.body?JSON.parse(opts.body):undefined,cookie});
     if(r.headers['set-cookie'])cookie=r.headers['set-cookie'][0].split(';')[0];
     return {status:r.statusCode??r.status,async json(){return r.body;}};
   }
 });
 const click=async (id,event)=>{
   nodes[id].events[event]({preventDefault(){}});
   while(btn.disabled)await new Promise(r=>setTimeout(r,15));
 };
 assert.equal(nodes.acesso.hidden,false);
 nodes.email.value=email;nodes.senha.value=pw;
 await click('acesso','submit');
 assert.equal(nodes.senha.value,'');
 assert.equal(nodes.sessao.hidden,false);
 assert.match(nodes.mensagem.textContent,/Sessão iniciada/);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_auth.session')).rows[0].n,1);
 nodes.codigo.value='QA-A';await click('empresa','submit');
 assert.match(nodes.mensagem.textContent,/Acesso confirmado: Operações/);
 nodes.codigo.value='QA-B';await click('empresa','submit');
 assert.match(nodes.mensagem.textContent,/sem acesso/);
 const before=cookie;
 await click('sair','click');
 assert.match(nodes.mensagem.textContent,/Sessão encerrada/);
 assert.equal((await call('/pilot/staff/access?company=QA-A',{cookie:before})).status,403);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_auth.session')).rows[0].n,0);
 const audit=(await q('SELECT action,outcome,actor_ref,company_ref FROM nextos_privacy.auth_event')).rows;
 assert.equal(audit.length,5);
 assert.ok(!JSON.stringify(audit).includes(email));
 assert.match(audit.find(e=>e.outcome==='allowed').actor_ref,/^[a-f0-9]{64}$/);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_privacy.staff_account_attempt')).rows[0].n,1);
 console.log('OK: HTTPS nextflowss.com local; senha sem PIN; sessão SQL; isolamento; logout; auditoria; limitador.');
 console.log((await q('select version()')).rows[0].version);
} finally { if(server?.listening) await new Promise(ok=>server.close(ok)); await db.close(); await rm(dir,{recursive:true,force:true}); }
