// QA only. All inputs are generated fixtures, and the database must be disposable.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPilotHandler } from './http.mjs';
import { createPilotPortal } from './portal.mjs';
import { postgresPortal, statements } from './portal-postgres.mjs';
import { hashPortalPin, verifyPortalPin, issuePortalSession, verifyPortalSession } from '../../base44/shared/client-portal-security.ts';

const container=process.env.NEXTOS_QA_CONTAINER;
if (!/^nextos-portal-https-qa-[0-9]+$/.test(container ?? '')) throw Error('Use a disposable QA container');
const psql=(sql,{engine='nextos_qa_owner',vars=[]}={})=>execFileSync('docker',
  ['exec','-i',container,'psql','-XqAt','-v','ON_ERROR_STOP=1','-h','/tmp','-U',engine,'-d','postgres',...vars.flatMap((v,i)=>['-v',`v${i}=${v}`])],
  {input:sql,encoding:'utf8',timeout:10000}).trim();
const pool={async query(sql,params){
  if (!Object.values(statements).includes(sql)) throw Error('Only named pilot statements are supported');
  const args=params.map((_,i)=>`:'v${i}'`).join(',');
  return {rows:JSON.parse(psql(`PREPARE pilot AS WITH r AS (${sql}) SELECT COALESCE(json_agg(r),'[]'::json) FROM r;\nEXECUTE pilot(${args});\n`,
    {engine:'nextos_qa_portal',vars:params}))};
}};
const root=mkdtempSync(join(tmpdir(),'nextos-pg-https-'));
const keyPath=join(root,'key.pem'),certPath=join(root,'cert.pem');
const link='qa-'+randomBytes(18).toString('hex'),other='qa-'+randomBytes(18).toString('hex');
const digest=v=>createHash('sha256').update(v).digest('hex');
const secret=randomBytes(32).toString('hex');
const firstPin=String(1000+randomBytes(2).readUInt16BE()%9000);
const secondPin=String(1000+(Number(firstPin)-1000+1)%9000);
const firstHash=await hashPortalPin(firstPin,'client-a',secret);
const secondHash=await hashPortalPin(secondPin,'client-a',secret);
let server;
try{
  psql('CREATE ROLE nextos_qa_portal LOGIN;');
  psql(readFileSync(new URL('./portal-schema.sql',import.meta.url),'utf8'));
  psql(`GRANT USAGE ON SCHEMA nextos_portal_pilot TO nextos_qa_portal;
  GRANT SELECT ON nextos_portal_pilot.access_link,nextos_portal_pilot.file_binding TO nextos_qa_portal;
  GRANT SELECT,INSERT,UPDATE ON nextos_portal_pilot.pin_attempt TO nextos_qa_portal;
  INSERT INTO nextos_portal_pilot.access_link(link_hash,company_id,client_id,cycle_id,pin_hash,expires_at,enabled)
    VALUES (:'v0','A','client-a','cycle-a',:'v2',now()+interval '1 hour',true),(:'v1','B','client-b','cycle-b',:'v2',now()+interval '1 hour',true);
  INSERT INTO nextos_portal_pilot.file_binding VALUES
    (:'v0','A','client-a','cycle-a','client','qa-client-a',true),(:'v0','A','client-a','cycle-a','production','qa-production-a',true),
    (:'v1','B','client-b','cycle-b','client','qa-client-b',true);
  `,{vars:[digest(link),digest(other),firstHash]});
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',keyPath,'-out',certPath,
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
  const cert=readFileSync(certPath);
  const fixture=Buffer.from('%PDF-1.7\nQA-client-a-only\n');
  writeFileSync(join(root,'qa-client-a.pdf'),fixture,{mode:0o600});
  writeFileSync(join(root,'qa-production-a.pdf'),'%PDF-1.7\nQA-staff-only\n',{mode:0o600});
  let handler;
  server=createServer({cert,key:readFileSync(keyPath)},(req,res)=>handler(req,res));
  await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
  const origin='https://127.0.0.1:'+server.address().port;
  const adapter=postgresPortal(pool,async objectId=>{
    assert.equal(objectId,'qa-client-a');
    return readFileSync(join(root,objectId+'.pdf'));
  });
  handler=createPilotHandler({origin,service:{},portal:createPilotPortal({...adapter,secret,crypto:{hashPortalPin,verifyPortalPin,issuePortalSession,verifyPortalSession}})});
  const req=(path,{pin,cookie}={})=>new Promise((ok,err)=>{
    const r=request(origin+path,{method:pin?'POST':'GET',ca:cert,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(pin?{'Content-Type':'application/json'}:{})}},res=>{
      const out=[];res.on('data',c=>out.push(c));res.on('end',()=>ok({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(out)}));
    });r.on('error',err);r.end(pin?JSON.stringify({pin,link}):undefined);
  });
  const pin=v=>req('/pilot/portal/pin',{pin:v}), get=(cookie,l=link)=>req('/pilot/portal/client.pdf?link='+l,{cookie});
  const cookie=r=>r.headers['set-cookie'][0].split(';')[0];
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
}finally{
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  rmSync(root,{recursive:true,force:true});
}
