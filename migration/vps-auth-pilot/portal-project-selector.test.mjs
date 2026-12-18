import test from 'node:test';
import assert from 'node:assert/strict';
import {createPilotPortal} from './portal.mjs';
import {createPilotHandler} from './http.mjs';

const link='fixture-link',version='40000000-0000-4000-8000-000000000001';
function setup(scopeType){
 const scope={empresaId:'company-fixture',clientId:'client-fixture',scopeType,scopeId:'same-id',pinHash:'pin-fixture'};
 const sessions=new Set(),storageReads=[];
 const portal=createPilotPortal({secret:'fixture',admitPinAttempt:async key=>key===link,
  crypto:{verifyPortalPin:async(pin,client,hash)=>pin==='1234'&&client===scope.clientId&&hash===scope.pinHash},
  repository:{activeScope:async key=>key===link?scope:null,
   createSession:async(hash,key,actual)=>{assert.equal(key,link);assert.equal(actual,scope);sessions.add(hash);return true;},
   scopeForSession:async(hash,key)=>key===link&&sessions.has(hash)?scope:null,
   revokeSession:async hash=>sessions.delete(hash),currentContract:async actual=>({documentId:'fixture-document',scopeId:actual.scopeId}),
   listApprovedClientPdfVersions:async actual=>actual===scope?[{id:version}]:[],
   approvedClientPdf:async(actual,id)=>{if(actual!==scope||id!==version)return null;storageReads.push(id);return Buffer.from('%PDF-1.7 fixture');}
 }});
 return {portal,storageReads};
}
test('old project selector works only for the authorized project and exact version',async()=>{
 const {portal,storageReads}=setup('project');
 const token=await portal.signIn(link,'1234','project:same-id');
 assert.match(token,/^[A-Za-z0-9_-]{43}$/);
 assert.deepEqual(await portal.readAccess(token,link,'project:same-id'),{authenticated:true,clientPdfAvailable:true,clientPdfVersions:[{id:version}]});
 assert.equal((await portal.currentContract(token,link,'project:same-id')).scopeId,'same-id');
 assert.equal(await portal.clientPdf(token,link,'project:same-id'),null);
 assert.equal(await portal.clientPdf(token,link,'project:same-id','unknown-version'),null);
 assert.equal((await portal.clientPdf(token,link,'project:same-id',version)).toString(),'%PDF-1.7 fixture');
 await portal.signOut(token);
 assert.equal(await portal.clientPdf(token,link,'project:same-id',version),null);
 assert.deepEqual(storageReads,[version]);
});
test('selectors cannot cross type, ID, link or session',async()=>{
 for(const [type,allowed,denied] of [['project','project:same-id',['same-id','project:another-id','project:','PROJECT:same-id','']],['cycle','same-id',['project:same-id','another-id','']]]){
  const {portal,storageReads}=setup(type),token=await portal.signIn(link,'1234');
  assert.equal(await portal.canAccess(token,link,allowed),true);
  for(const wrong of denied){assert.equal(await portal.signIn(link,'1234',wrong),null);assert.equal(await portal.clientPdf(token,link,wrong,version),null);}
  assert.equal(await portal.clientPdf(token,'separate-link',allowed,version),null);
  assert.equal(await portal.clientPdf(null,link,allowed,version),null);
  assert.equal(storageReads.length,0);
 }
});
test('encoded project selector survives HTTP boundary; duplicate c never qualifies',async()=>{
 const {portal,storageReads}=setup('project');
 const handler=createPilotHandler({origin:'https://fixture.example',portal});
 const token=await portal.signIn(link,'1234');
 async function read(query){let status,headers;
  await handler({url:'/pilot/portal/client.pdf?link='+link+'&version='+version+query,method:'GET',socket:{encrypted:true},headers:{host:'fixture.example',cookie:'__Host-nextos_portal_pilot='+token}},{writeHead(code,values){status=code;headers=values;},end(){}});
  return {status,headers};
 }
 assert.equal((await read('&c=project%3Asame-id&c=project%3Asame-id')).status,403);
 assert.equal(storageReads.length,0);
 const result=await read('&c=project%3Asame-id');
 assert.equal(result.status,200);
 assert.equal(result.headers['Cache-Control'],'private, no-store');
 assert.deepEqual(storageReads,[version]);
});
