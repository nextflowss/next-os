import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createNativeClient} from './original-ui/native-client.mjs';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {parsePrivateSettings} from './native-private-runtime.mjs';
import {boundContractVersionMetadata,nativeContractVersionResponse,openPrivateContractVersionMetadata} from './native-contract-version-metadata.mjs';

const stamp='2026-12-12T12:00:00.000Z';
const version={id:'00000000-0000-0000-0000-000000000001',document_version:'v1',status_documento:'emitido',generated_at:stamp};
const input={operation:'list_contract_version_metadata',empresaId:'qa-a',contractId:'qa-contract'};
const testProfile={id:'qa-profile',user_id:'qa-user',empresa_id:'qa-a',email_normalizado:'qa@example.invalid',status:'ativo',arquivado:false,papel:'admin',modulos_habilitados:['contratos'],categorias_responsabilidade:[]};
const testScope={id:'qa-user',email:'qa@example.invalid',role:'admin',company:{id:'qa-a',status:'ativa',arquivado:false,plano:'business'},profile:testProfile,manualTaskReady:false};
test('gates default off and never accept a naked/unverified capability pool',()=>{
 assert.equal(parsePrivateSettings({database:'nextos_migration_qa1',port:18449}).contractVersionMetadataRead,undefined);
 assert.throws(()=>parsePrivateSettings({database:'nextos',port:18449,contractVersionMetadataRead:true}));
 assert.equal(parsePrivateSettings({database:'nextos_migration_qa1',port:18449,contractVersionMetadataRead:true}).contractVersionMetadataRead,true);
 assert.throws(()=>boundContractVersionMetadata({query(){}}));
});
test('preserves only exact public projection; refuses unreviewed values or duplicate versions',()=>{
 assert.deepEqual(nativeContractVersionResponse([version]),[version]);
 for(const x of [[{...version,snapshot:{}}],[{...version,document_hash:'test'}],[{...version,generated_at:'wrong'}],[version,version]])assert.throws(()=>nativeContractVersionResponse(x));
});
test('native facade posts just the metadata listing without adding a preview, issue or portal path',async()=>{
 const posts=[];
 const client=createNativeClient({transport:async(path,options)=>{
  posts.push([path,JSON.parse(options.body)]);return Response.json({documents:[version],metadataOnly:true});
 }});
 assert.equal((await client.functions.invoke('manageContractDocument',{operation:'list_versions',empresaId:'qa-a',contractId:'qa-contract'})).data.metadataOnly,true);
 for(const op of ['get_version','issue','record_download','preview','get_company_settings'])
  await assert.rejects(client.functions.invoke('manageContractDocument',{operation:op,empresaId:'qa-a',contractId:'qa-contract'}));
 await assert.rejects(client.functions.invoke('cycleShare',{operation:'public_contract_document'}));
 assert.deepEqual(posts,[['/api/v1/native/authorized-data',input]]);
});
test('read is scoped and fails closed without consented adapter, unauthorized callers or audit',async()=>{
 let q=0,selected=testScope, present=true, failAudit=false;
 const db={query:async(sql)=>{
  if(sql.includes('FROM nextos_auth.session'))return {rows:selected?[selected]:[]};
  if(sql.includes("resource='Contrato'"))return {rows:present?[{present:1}]:[]};
  throw Error('unexpected method');
 }};
 const opts={withTransaction:fn=>fn(db),record:async()=>{if(failAudit)throw Error('audit unavailable');},key:Buffer.alloc(32,7)};
 const serve=createNativeOperationalService({...opts,contractVersionMetadata:{list:async(v)=>{q++;assert.equal(v.companyId,'qa-a');assert.equal(v.contractId,'qa-contract');assert.match(v.sessionHash,/^[a-f0-9]{64}$/);return[version];}}});
 const request={token:'T'.repeat(43),body:input};
 assert.equal((await createNativeOperationalService(opts)(request)).status,503);
 assert.equal((await serve({...request,body:{...input,documentId:'extra'}})).status,400);
 selected={...testScope,role:'operations',profile:{...testProfile,papel:'producao'}};
 assert.equal((await serve(request)).status,403);
 selected=testScope;present=false;
 assert.equal((await serve(request)).status,404);
 assert.equal(q,0);present=true;
 assert.deepEqual(await (await serve(request)).json(),{documents:[version],metadataOnly:true});
 failAudit=true;
 assert.equal((await serve(request)).status,503);
});
test('config read capability pins exact SQL source and closes the dedicated pool on divergence',async()=>{
 const sql=await readFile(new URL('./native-contract-version-metadata.sql',import.meta.url),'utf8');
 const source=sql.match(/AS \$fn\$([\s\S]*?)\$fn\$/)[1];
 let valid=true,closed=0;
 class Pool{
  on(){}
  end(){closed++;return Promise.resolve();}
  query(s){return Promise.resolve(s.startsWith('WITH')?{rows:[{ok:true,source:valid?source:source+'\n'}]}:{rows:[version]});}
 }
 const cfg={Pool,database:'nextos_migration_qa1',password:'a'.repeat(64)};
 const p=await openPrivateContractVersionMetadata(cfg);
 assert.deepEqual(await boundContractVersionMetadata(p).list({}),[version]);
 valid=false;
 await assert.rejects(openPrivateContractVersionMetadata(cfg));
 assert.equal(closed,1);
});
