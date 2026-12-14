// QA only, using native PostgreSQL 16 in a fresh local cluster. Never connect to production.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer,request} from 'node:https';
import {runInNewContext} from 'node:vm';
import {createStaffWeb} from './staff-web.mjs';
import pg from 'pg';
import {createStaffWorkspaces} from './staff-workspaces.mjs';
import {createStaffProjects} from './staff-projects.mjs';
import {hashPassword} from './session.mjs';
import {postgresStore} from './postgres.mjs';
import {postgresAuditAppend} from './privacy-audit.mjs';
import {createStaffRuntime,postgresStaffLimiter} from './staff-runtime.mjs';

const dir=await mkdtemp(join(tmpdir(),'nextos-db-tls-'));
const secretFile=process.env.NEXTOS_QA_PASSWORD_FILE;
const portNumber=Number(process.env.NEXTOS_QA_PORT);
if (!/^\/tmp\/nextos-staff-pg16-[A-Za-z0-9]+\/pgpass$/.test(secretFile??'') || !Number.isInteger(portNumber) || portNumber<1024 || portNumber>65535) throw Error('Provide a throwaway password file for a fresh QA cluster');
const db=new pg.Pool({host:'127.0.0.1',password:(await readFile(secretFile,'utf8')).trim(),port:portNumber,database:'nextos_staff_qa',user:'nextos_qa_owner',max:4,connectionTimeoutMillis:3000,statement_timeout:3000});
const pw=randomBytes(24).toString('hex'), email='staff-qa@example.invalid';
const q=(...args)=>db.query(...args);
const asRole=role=>({async query(sql,args){
  if (!['qa_auth','qa_audit','qa_limit','qa_projects'].includes(role)) throw Error('Role not allowed');
  const client=await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE '+role);
    const result=await client.query(sql,args);
    await client.query('COMMIT');
    return result;
  } catch(err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {client.release();}
}});
let server;
try {
 assert.match((await q('SELECT version()')).rows[0].version,/^PostgreSQL 16\./);
 assert.equal((await q("SELECT count(*)::int AS n FROM pg_namespace WHERE nspname IN ('nextos_auth','nextos_privacy')")).rows[0].n,0);
 for (const f of ['schema','privacy-schema','staff-federated-schema','staff-limiter-schema','staff-projects-schema']) await q(await readFile(new URL('./'+f+'.sql',import.meta.url),'utf8'));
 await q(`CREATE ROLE qa_auth NOLOGIN;
 CREATE ROLE qa_audit NOLOGIN;
 CREATE ROLE qa_limit NOLOGIN;
 CREATE ROLE qa_projects NOLOGIN;
 GRANT USAGE ON SCHEMA nextos_auth TO qa_auth;
 GRANT SELECT ON nextos_auth.identity,nextos_auth.membership TO qa_auth;
 GRANT SELECT,INSERT,DELETE ON nextos_auth.session TO qa_auth;
 GRANT USAGE ON SCHEMA nextos_privacy TO qa_audit,qa_limit;
 GRANT INSERT(id,occurred_at,action,outcome,provider,actor_ref,company_ref) ON nextos_privacy.auth_event TO qa_audit;

 GRANT SELECT,INSERT,UPDATE ON nextos_privacy.staff_global_attempt,nextos_privacy.staff_account_attempt TO qa_limit;
 GRANT USAGE ON SCHEMA nextos_auth,nextos_read_model TO qa_projects;
 GRANT SELECT(id,enabled,credential_version) ON nextos_auth.identity TO qa_projects;
 GRANT SELECT ON nextos_auth.membership,nextos_auth.session TO qa_projects;
 GRANT SELECT ON nextos_read_model.project,nextos_read_model.staff_project_grant TO qa_projects;
`);
 await assert.rejects(asRole('qa_audit').query('SELECT count(*) FROM nextos_privacy.auth_event'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_auth').query('SELECT count(*) FROM nextos_privacy.staff_account_attempt'),e=>e.code==='42501');
 await q('INSERT INTO nextos_auth.identity (id,email,password_hash,enabled) VALUES ($1,$2,$3,true)', ['qa-staff',email,await hashPassword(pw)]);
 await q("INSERT INTO nextos_auth.membership VALUES ('qa-staff','QA-A','operations',true),('qa-staff','QA-C','operations',true),('qa-staff','QA-D','operations',true),('qa-staff','QA-B','finance',false)");
 await q(`INSERT INTO nextos_read_model.staff_project_grant VALUES ('QA-A','qa-staff'),('QA-C','qa-staff');
 INSERT INTO nextos_read_model.project (company_id,project_id,title,status,archived)
 SELECT 'QA-A','p'||lpad(i::text,2,'0'),'Projeto '||i,'planejamento',i=33 FROM generate_series(1,33) AS i;
 INSERT INTO nextos_read_model.project VALUES ('QA-B','p01','Projeto de outra empresa','agendado',false);`);
 await assert.rejects(asRole('qa_projects').query('SELECT password_hash FROM nextos_auth.identity'),e=>e.code==='42501');
 await assert.rejects(asRole('qa_projects').query("UPDATE nextos_read_model.project SET archived=true"),e=>e.code==='42501');
 const key=join(dir,'key.pem'), crt=join(dir,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=nextflowss.com','-addext','subjectAltName=DNS:nextflowss.com','-keyout',key,'-out',crt],{stdio:'ignore'});
 const cert=await readFile(crt);
 let handler;
 server=createServer({key:await readFile(key),cert},(req,res)=>handler(req,res,(_,r)=>{r.writeHead(404);r.end();}));
 await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
 const port=server.address().port, origin='https://nextflowss.com:'+port;
 const runtime=await createStaffRuntime({origin,store:postgresStore(asRole('qa_auth')),append:postgresAuditAppend(asRole('qa_audit')),consume:postgresStaffLimiter(asRole('qa_limit')),auditKey:randomBytes(32),limiterKey:randomBytes(32)});
 handler=createStaffWeb({origin,runtime,staffProjects:createStaffProjects({origin,pool:asRole('qa_projects')}),staffWorkspaces:createStaffWorkspaces({origin,pool:asRole('qa_projects')})});
 const call=(path,{body,cookie,method=body?'POST':'GET'}={})=>new Promise((ok,fail)=>{
   const r=request({hostname:'127.0.0.1',port,path,servername:'nextflowss.com',agent:false,ca:cert,method,headers:{Host:'nextflowss.com:'+port,Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})}},resp=>{
     const data=[];resp.on('data',c=>data.push(c));resp.on('end',()=>ok({status:resp.statusCode,headers:resp.headers,body:resp.headers['content-type']?.startsWith('application/json')?JSON.parse(Buffer.concat(data).toString()||'null'):Buffer.concat(data).toString()}));
   });r.on('error',fail);r.end(body?JSON.stringify(body):undefined);
 });
 const page=await call('/entrar');
 assert.equal(page.status,200);
 assert.match(page.body,/Entrar no Next OS/);
 assert.match(page.body,/type="password"/);
 assert.match(page.body,/<select id="codigo" required data-workspaces="true">/);
 assert.doesNotMatch(page.body,/PIN|base44/i);
 assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
 assert.equal(page.headers['cache-control'],'no-store');
 assert.equal((await call('/entrar/estilo.css')).status,200);
 assert.equal((await call('/entrar',{method:'POST'})).status,405);
 const script=await call('/entrar/sessao.js');
 assert.equal(script.status,200);
 const ids=['acesso','sessao','empresa','mensagem','email','senha','codigo','sair','projetos','projetos-lista','projetos-status','projetos-mais'];
 const nodes=Object.fromEntries(ids.map(id=>[id,{value:'',textContent:'',events:{},hidden:true,
   addEventListener(name,fn){this.events[name]=fn;},focus(){},append(item){this.textContent+=item.textContent;}}]));
 nodes.codigo.dataset={workspaces:'true'};
 let cookie;
 const btn={disabled:false};
 runInNewContext(script.body,{
   document:{getElementById:id=>nodes[id],querySelectorAll:()=>[btn],createElement:()=>({})},
   async fetch(path,opts){
     assert.ok(path.startsWith('/pilot/staff/')||path.startsWith('/api/v1/staff/projects?')||path==='/api/v1/staff/workspaces');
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
 assert.match(nodes.codigo.textContent,/QA-A/);
 assert.doesNotMatch(nodes.codigo.textContent,/QA-B/);
 const route='/api/v1/staff/workspaces';
 assert.equal((await call(route)).status,403);
 const workspaces=await call(route,{cookie});
 assert.equal(workspaces.status,200);
 assert.deepEqual(workspaces.body.workspaces,[
   {companyId:'QA-A',role:'operations',projectsRead:true},
   {companyId:'QA-C',role:'operations',projectsRead:true},
   {companyId:'QA-D',role:'operations',projectsRead:false}
 ]);
 assert.equal((await call(route+'?company=QA-B',{cookie})).status,400);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_auth.session')).rows[0].n,1);
 nodes.codigo.value='QA-A';await click('empresa','submit');
 assert.match(nodes.mensagem.textContent,/Acesso confirmado: Operações/);
 assert.match(nodes['projetos-lista'].textContent,/Projeto 1 · Planejamento/);
 assert.equal(nodes['projetos-mais'].hidden,false);
 await click('projetos-mais','click');
 assert.match(nodes['projetos-lista'].textContent,/Projeto 32 · Planejamento/);
 assert.doesNotMatch(nodes['projetos-lista'].textContent,/Projeto 33|outra empresa/);
 nodes.codigo.value='QA-B';await click('empresa','submit');
 assert.match(nodes.mensagem.textContent,/sem acesso/);
 const before=cookie;
 const endpoint='/api/v1/staff/projects?company=';
 const pageOne=await call(endpoint+'QA-A',{cookie});
 assert.equal(pageOne.status,200);
 assert.equal(pageOne.body.records.length,30);
 assert.deepEqual(Object.keys(pageOne.body.records[0]).sort(),['id','status','title']);
 assert.equal(pageOne.body.next,'p30');
 const pageTwo=await call(endpoint+'QA-A&after=p30',{cookie});
 assert.deepEqual(pageTwo.body.records.map(r=>r.id),['p31','p32']);
 assert.equal(pageTwo.body.next,null);
 assert.equal((await call(endpoint+'QA-B',{cookie})).status,403);
 const empty=await call(endpoint+'QA-C',{cookie});
 assert.equal(empty.status,200);assert.deepEqual(empty.body.records,[]);
 assert.equal((await call(endpoint+'QA-D',{cookie})).status,403);
 assert.equal((await call(endpoint+'QA-A')).status,403);

 await click('sair','click');
 assert.match(nodes.mensagem.textContent,/Sessão encerrada/);
 assert.equal((await call('/pilot/staff/access?company=QA-A',{cookie:before})).status,403);
 assert.equal((await call(endpoint+'QA-A',{cookie:before})).status,403);
 assert.equal((await call(route,{cookie:before})).status,403);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_auth.session')).rows[0].n,0);
 const audit=(await q('SELECT action,outcome,actor_ref,company_ref FROM nextos_privacy.auth_event')).rows;
 assert.equal(audit.length,5);
 assert.ok(!JSON.stringify(audit).includes(email));
 assert.match(audit.find(e=>e.outcome==='allowed').actor_ref,/^[a-f0-9]{64}$/);
 assert.equal((await q('SELECT count(*)::int AS n FROM nextos_privacy.staff_account_attempt')).rows[0].n,1);
 console.log('OK: HTTPS nextflowss.com local; senha sem PIN; sessão SQL; isolamento; logout; auditoria; limitador; projetos somente leitura paginados; seletor de empresas por sessão, vínculo e permissão.');
 console.log((await q('select version()')).rows[0].version);
} finally { if(server?.listening) await new Promise(ok=>server.close(ok)); await db.end(); await rm(dir,{recursive:true,force:true}); }
