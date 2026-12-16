import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createNativeOperationalHttp} from './native-operational-http.mjs';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {createNativeClient} from './original-ui/native-client.mjs';
const origin='https://nextflowss.com';
const token='x'.repeat(43);
const audio=new File([Uint8Array.of(4,7,9,0)],'dados-do-cliente.webm',{type:'audio/webm'});
const scope=(role='operations')=>({id:'ident-a',email:'a@example.test',role,manualTaskReady:false,
 company:{id:'empresa-a',status:'ativa',arquivado:false,plano:'start'},
 profile:{id:'profile-a',user_id:'ident-a',empresa_id:'empresa-a',email_normalizado:'a@example.test',
  status:'ativo',arquivado:false,papel:role==='operations'?'producao':'financeiro',
  modulos_habilitados:role==='operations'?['tarefas']:['financeiro'],categorias_responsabilidade:[]}});
function setup({rows=[scope()],configured=true,reserve=true,provider,requestHeaders={},timeoutMs,revokeDuringUpload=false}={}) {
 const counts={fetch:0,reserve:0,audit:0};
 const stream={iterator:0,resume:0};let reads=0;
 const execute=createNativeOperationalService({key:Buffer.alloc(32,1),
  withTransaction:op=>op({query:async(_sql,args)=>({rows:args[1]==='empresa-a'&&(!revokeDuringUpload||reads++===0)?rows:[]})}),
  record:async()=>{counts.audit++;}});
 let transcription;
 if(configured) transcription={key:'test-only',model:'gpt-transcribe',companyIds:['empresa-a'],timeoutMs,
  reserve:async({companyId})=>{assert.equal(companyId,'empresa-a');counts.reserve++;return reserve;},
  fetcher:async(url,{body,headers,method,redirect,signal})=>{
   counts.fetch++;assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');assert.equal(method,'POST');
   assert.equal(redirect,'error');assert.equal(headers.authorization,'Bearer test-only');
   assert.equal(body.get('file').name,'audio.webm');assert.equal(body.get('file').type,'audio/webm');
   assert.deepEqual(new Uint8Array(await body.get('file').arrayBuffer()),Uint8Array.of(4,7,9,0));
   assert.equal(body.get('model'),'gpt-transcribe');
   return provider?provider(signal):Response.json({text:'texto confirmado'});
  }};
 const handler=createNativeOperationalHttp({origin,execute,transcription});
 const transport=async(path,init)=>{
  const web=new Request(origin+path,init);
  const req=Object.assign(Readable.from([Buffer.from(await web.arrayBuffer())]),{
   url:path,method:init.method,socket:{encrypted:true},
   headers:{host:'nextflowss.com',origin,cookie:'__Host-nextos_staff='+token,
    'content-type':web.headers.get('content-type'),'x-nextos-company':web.headers.get('x-nextos-company'),...requestHeaders}});
  const iterator=req.iterator.bind(req),resume=req.resume.bind(req);
  req.iterator=(...args)=>{stream.iterator++;return iterator(...args);};
  req.resume=(...args)=>{stream.resume++;return resume(...args);};
  return new Promise((resolve,reject)=>handler(req,{
   writeHead(status,headers){Object.assign(this,{status,headers,headersSent:true});},
   end(payload){resolve(new Response(payload,{status:this.status,headers:this.headers}));},
   destroy(){reject(Error('response aborted'));},
  },()=>reject(Error('unexpected fallthrough'))));
 };
 return {client:createNativeClient({transport}),transport,counts,stream};
}
test('original façade preserves file → same-origin handler → fixed provider + response shape',async()=>{
 const {client,counts}=setup();
 assert.deepEqual(await client.functions.invoke('transcribeAudio',{empresaId:'empresa-a',audio}),{data:{text:'texto confirmado'}});
 assert.deepEqual(counts,{fetch:1,reserve:1,audit:1});
});
test('missing token, other origin/company and role do not invoke the provider',async()=>{
 for(const [parameters,company,status] of [
  [{requestHeaders:{cookie:''}},'empresa-a',401],
  [{requestHeaders:{origin:'https://other.invalid'}},'empresa-a',403],
  [{},'empresa-b',403],
  [{rows:[scope('finance')]},'empresa-a',403],
 ]){
  const {client,counts}=setup(parameters);
  await assert.rejects(client.functions.invoke('transcribeAudio',{empresaId:company,audio}),{status});
  assert.equal(counts.fetch,0);assert.equal(counts.reserve,0);
 }
});
test('disabled capability, quota reservation denied and invalid file do not invoke provider',async()=>{
 for(const [parameters,file,status] of [
  [{configured:false},audio,503],
  [{reserve:false},audio,429],
  [{},new File(['no'],'bad.txt',{type:'text/plain'}),400],
 ]){
  const {client,counts}=setup(parameters);
  await assert.rejects(client.functions.invoke('transcribeAudio',{empresaId:'empresa-a',audio:file}),{status});
  assert.equal(counts.fetch,0);
 }
});
test('JSON cannot invoke the internal permission operation',async()=>{
 const {transport,counts}=setup();
 const result=await transport('/api/v1/native/authorized-data',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({operation:'native_transcription_permission',empresaId:'empresa-a',transcriptionPermission:true})});
 assert.equal(result.status,503);assert.equal(counts.audit,0);
});
test('safe quota classification and malformed success do not echo provider details',async()=>{
 for(const [provider,code] of [
  [()=>Response.json({error:{code:'insufficient_quota',message:'private provider diagnostic'}},{status:429}),'OPENAI_INSUFFICIENT_QUOTA'],
  [()=>Response.json({text:{secret:'private provider diagnostic'}}),'OPENAI_TRANSCRIPTION_FAILED'],
 ]){
  const {client}=setup({provider});
  await assert.rejects(client.functions.invoke('transcribeAudio',{empresaId:'empresa-a',audio}),error=>
   error.code===code&&!error.message.includes('private provider diagnostic'));
 }
});
test('timeout aborts provider; a second fresh attempt can succeed',async()=>{
 let first=true;
 const {client,counts}=setup({timeoutMs:12,provider:signal=>{
  if(!first)return Response.json({text:'recuperado'});
  first=false;
  return new Promise((_,reject)=>{
   const hold=setTimeout(()=>reject(Error('test timeout')),1000);
   const abort=()=>{clearTimeout(hold);reject(signal.reason);};
   if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});
  });
 }});
 await assert.rejects(client.functions.invoke('transcribeAudio',{empresaId:'empresa-a',audio}),{code:'OPENAI_TIMEOUT'});
 assert.deepEqual(await client.functions.invoke('transcribeAudio',{empresaId:'empresa-a',audio}),{data:{text:'recuperado'}});
 assert.equal(counts.fetch,2);
});
test('oversize transport and unexpected multipart fields are rejected before quota/provider',async()=>{
 const f=new FormData();f.set('empresaId','empresa-a');f.set('audio',audio);f.set('internal_profile_id','not-authorized');
 const oversize=setup({requestHeaders:{'content-length':'13000000'}});
 assert.equal((await oversize.transport('/api/v1/native/authorized-data',{method:'POST',headers:{'X-NextOS-Company':'empresa-a'},body:f})).status,413);
 const unexpected=setup();
 assert.equal((await unexpected.transport('/api/v1/native/authorized-data',{method:'POST',headers:{'X-NextOS-Company':'empresa-a'},body:f})).status,400);
 for(const {counts} of [oversize,unexpected])assert.deepEqual(counts,{fetch:0,reserve:0,audit:0});
});

test('an expired scope is rejected without iterating or draining the upload body',async()=>{
 const {transport,counts,stream}=setup({rows:[]});
 const f=new FormData();f.set('empresaId','empresa-a');f.set('audio',audio);
 const response=await transport('/api/v1/native/authorized-data',{
  method:'POST',headers:{'X-NextOS-Company':'empresa-a'},body:f,
 });
 assert.equal(response.status,403);
 assert.equal(response.headers.get('connection'),'close');
 assert.deepEqual(stream,{iterator:0,resume:0});
 assert.deepEqual(counts,{fetch:0,reserve:0,audit:1});
});
test('multipart company cannot differ from authorized header, and revoked scope cannot incur cost',async()=>{
 const mismatch=setup({requestHeaders:{'x-nextos-company':'empresa-a'}});
 await assert.rejects(mismatch.client.functions.invoke('transcribeAudio',{empresaId:'empresa-b',audio}),{status:403});
 assert.deepEqual(mismatch.counts,{fetch:0,reserve:0,audit:0});
 const revocation=setup({revokeDuringUpload:true});
 await assert.rejects(revocation.client.functions.invoke('transcribeAudio',{empresaId:'empresa-a',audio}),{status:403});
 assert.deepEqual(revocation.counts,{fetch:0,reserve:0,audit:1});
});
