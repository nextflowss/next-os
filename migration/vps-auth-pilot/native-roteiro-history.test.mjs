import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {createNativeClient} from './original-ui/native-client.mjs';

const token='a'.repeat(43), scope='workspace-a', email='staff@example.invalid';
const row=(id,cycle)=>({id,empresa_id:scope,ciclo_mensal_id:cycle,numero_geracao:2,titulos:['Registro da consulta'],aprovacao_cliente_status:'aprovado'});

function nativeFixture({modules=['roteiros_ia'], rows=[row('history-a','cycle-a')]}={}){
 const profile={id:'profile-a',empresa_id:scope,user_id:'staff-a',email_normalizado:email,status:'ativo',
  arquivado:false,papel:'producao',modulos_habilitados:modules,categorias_responsabilidade:[]};
 let reads=0;
 const db={query:async(sql,args)=>{
  if(sql.includes('FROM nextos_auth.session'))return {rows:args[1]===scope?[{id:'staff-a',email,role:'operations',
   company:{id:scope,status:'ativa',arquivado:false,plano:'business'},profile,manualTaskReady:false}]:[]};
  if(sql.includes('FROM nextos_native.operational_record')){
   reads++;
   assert.match(sql,/WHERE company_id=\$1 AND payload @> \$2::jsonb AND resource=\$5/);
   assert.equal(args[0],scope);
   assert.deepEqual(JSON.parse(args[1]),{empresa_id:scope,ciclo_mensal_id:'cycle-a'});
   assert.equal(args[2],'gerado_em');
   assert.equal(args[4],'RoteiroGeracao');
   return {rows:rows.map(payload=>({payload}))};
  }
  throw new Error('Unexpected SQL call in read-only fixture');
 }};
 const execute=createNativeOperationalService({key:Buffer.alloc(32,1),record:async()=>{},withTransaction:fn=>fn(db)});
 const browser=createNativeClient({transport:(path,options)=>{
  assert.equal(path,'/api/v1/native/authorized-data');assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');
  return execute({token,body:JSON.parse(options.body)});
 }});
 const request=(empresaId=scope)=>browser.functions.invoke('nextosAuthorizedData',{operation:'list_resources',empresaId,resources:['RoteiroGeracao'],
  filters:{RoteiroGeracao:{ciclo_mensal_id:'cycle-a'}},sort:{RoteiroGeracao:'-gerado_em'}});
 return {request,reads:()=>reads};
}

test('same-origin facade reads a reconciled roteiro history through existing cycle and company fences',async()=>{
 const f=nativeFixture();
 const reply=await f.request();
 assert.deepEqual(reply.data.resources.RoteiroGeracao,[{id:'history-a',ciclo_mensal_id:'cycle-a',numero_geracao:2,
  titulos:['Registro da consulta'],aprovacao_cliente_status:'aprovado'}]);
 assert.equal(f.reads(),1);
 await assert.rejects(f.request('other-workspace'),{status:403});
 assert.equal(f.reads(),1);
});

test('a profile without the module is denied before roteiro rows are queried',async()=>{
 const f=nativeFixture({modules:['tarefas']});
 await assert.rejects(f.request(),{status:403});
 assert.equal(f.reads(),0);
});

test('defensive backend rejects results with the wrong cycle instead of displaying them',async()=>{
 const f=nativeFixture({rows:[row('unexpected','other-cycle')]});
 await assert.rejects(f.request());
});

