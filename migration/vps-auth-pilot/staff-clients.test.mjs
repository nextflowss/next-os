import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createStaffClients,listClientsSql} from './staff-clients.mjs';

const origin='https://nextflowss.com',token='A'.repeat(43);
const fixture=(id='c01')=>({id,name:'Cliente de teste',type:'pf',status:'lead',cpf:'should-not-leak',email:'private@example.invalid'});
function harness(result={actorId:'staff-a',records:[fixture()]},auditFails=false){
 const queries=[],events=[];
 const handle=createStaffClients({origin,pool:{async query(sql,args){queries.push([sql,args]);return {rows:[result]};}},record:async e=>{if(auditFails)throw Error('offline');events.push(e);}});
 async function call(url='/api/v1/staff/clients?company=A',headers={},method='GET',encrypted=true){
  const req={url,method,socket:{encrypted},headers:{host:'nextflowss.com',cookie:'__Host-nextos_staff='+token,...headers}};
  let reply;
  await handle(req,{writeHead(status,headers){reply={status,headers};},end(body){reply.body=JSON.parse(body);}},()=>{reply={status:404};});
  return reply;
 }
 return {call,queries,events};
}
test('projects-independent explicit clients grant, scoped query and minimized audited response',async()=>{
 const h=harness(),r=await h.call();
 assert.equal(r.status,200);assert.deepEqual(r.body,{companyId:'A',records:[{id:'c01',name:'Cliente de teste',type:'pf',status:'lead'}],next:null});
 assert.equal(r.headers['Cache-Control'],'private, no-store');
 assert.deepEqual(h.queries,[[listClientsSql,[createHash('sha256').update(token).digest('hex'),'A','']]]);
 assert.deepEqual(h.events,[{action:'access',outcome:'allowed',actorId:'staff-a',companyId:'A'}]);
 assert.match(listClientsSql,/staff_client_grant/);assert.match(listClientsSql,/m\.company_id=\$2 AND m\.enabled/);
 assert.match(listClientsSql,/company_id=\$2 AND NOT archived/);
 assert.doesNotMatch(listClientsSql,/cpf|email|password_hash|staff_project_grant/i);
});
test('unauthorized company is not an empty authorized result',async()=>{
 const denied=harness({actorId:null,records:[]});
 assert.equal((await denied.call('/api/v1/staff/clients?company=B')).status,403);
 assert.deepEqual(denied.events,[{action:'access',outcome:'denied'}]);
 const empty=harness({actorId:'staff-a',records:[]});
 assert.deepEqual((await empty.call()).body,{companyId:'A',records:[],next:null});
});
test('cursor pagination and malformed requests',async()=>{
 const h=harness({actorId:'staff-a',records:Array.from({length:31},(_,i)=>fixture('c'+String(i+1).padStart(2,'0')))});
 const r=await h.call();assert.equal(r.body.records.length,30);assert.equal(r.body.next,'c30');
 for(const url of ['/api/v1/staff/clients','/api/v1/staff/clients?company=A&company=B','/api/v1/staff/clients?company=A&email=x','/api/v1/staff/clients?company=A&after=bad%20id'])
  assert.equal((await h.call(url)).status,400);
 assert.equal((await h.call(undefined,{},'POST')).status,405);
 assert.equal((await h.call(undefined,{host:'other.invalid'})).status,403);
 assert.equal((await h.call(undefined,{},'GET',false)).status,403);
 assert.equal((await h.call(undefined,{cookie:'__Host-nextos_portal_pilot='+token})).status,403);
 assert.equal((await h.call(undefined,{cookie:'__Host-nextos_staff='+token+'; __Host-nextos_staff='+token})).status,403);
 assert.equal(h.queries.length,1);
});
test('fail closed on invalid projection and unavailable audit',async()=>{
 const bad=harness({actorId:'staff-a',records:[{...fixture(),status:'unknown'}]});
 assert.deepEqual((await bad.call()).body,{error:'clients_unavailable'});
 const unavailable=harness(undefined,true);
 const r=await unavailable.call();assert.equal(r.status,503);
 assert.deepEqual(r.body,{error:'clients_unavailable'});assert.equal(JSON.stringify(r).includes('Cliente de teste'),false);
});
