import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyClientPatch,createClientEditor,normalizeClientPatch} from './native-crm-editor.mjs';
import {canonicalClientSnapshot,bootstrapCanonicalClients} from './native-crm-bootstrap.mjs';
const record=(id='c1',company='A',changes={})=>({id,empresa_id:company,nome:'Cliente sintético',tipo_pessoa:'pf',status:'lead',arquivado:false,
 cpf:'fixture-document',email:'fixture@example.invalid',driveFolderId:'original-drive',...changes});
const snapshot=(clients,changes={})=>({companies:[{id:'A'},{id:'B'}],clients,expectedClientCount:clients.length,...changes});
test('canonical snapshot preserves original fields, rejects ambiguous rows or counts',()=>{
 const absent=record('legacy');delete absent.arquivado;
 const archived=record('archived','A',{arquivado:true});
 const projections=canonicalClientSnapshot(snapshot([absent,archived]));
 assert.deepEqual(projections.map(p=>p.archived),[false,true]);
 assert.deepEqual(projections.map(p=>p.payload),[absent,archived]);
 for(const flag of [null,'false','true',0])assert.throws(()=>canonicalClientSnapshot(snapshot([record('bad','A',{arquivado:flag})])),/invalid_client_snapshot/);
 const row=record();const mapped=canonicalClientSnapshot(snapshot([row]))[0];
 assert.deepEqual(mapped.payload,row);
 assert.throws(()=>canonicalClientSnapshot(snapshot([record('c1','X')])),/invalid_client_scope/);
 assert.throws(()=>canonicalClientSnapshot(snapshot([row,record('c1','B')])),/invalid_client_scope/);
 assert.throws(()=>canonicalClientSnapshot(snapshot([record('c1','A',{arquivado:undefined})])),/invalid_client_snapshot/);
 assert.throws(()=>canonicalClientSnapshot(snapshot([row],{expectedClientCount:2})),/snapshot_count_mismatch/);
});
test('legacy PF/PJ activation rules and immutable fields',()=>{
 const row=record();
 for(const patch of [{empresa_id:'B'},{id:'c2'},{driveFolderId:'new'},{arquivado:true},{nome:1},{status:'invalid'}])
  assert.throws(()=>normalizeClientPatch(patch),/invalid_patch/);
 assert.throws(()=>applyClientPatch(row,{status:'ativo'}),/client_data_incomplete/);
 const address={cep:'fixture',rua:'Rua teste',numero:'1',cidade:'Cidade teste',estado:'MA'};
 assert.equal(applyClientPatch(row,{...address,status:'ativo'}).status,'ativo');
 assert.throws(()=>applyClientPatch(row,{...address,tipo_pessoa:'pj',status:'ativo'}),/client_data_incomplete/);
 const pj=applyClientPatch(row,{...address,tipo_pessoa:'pj',razao_social:'Empresa teste',nome_fantasia:'Marca teste',cnpj:'fixture',status:'ativo'});
 assert.equal(pj.driveFolderId,'original-drive');assert.equal(pj.empresa_id,'A');
});
test('SQL bootstrap and editing are exact, scoped, versioned, atomic and replay-safe',async t=>{
 const engine=new PGlite();t.after(()=>engine.close());
 const db={async query(sql,params){const result=await engine.query(sql,params);return {...result,rowCount:result.affectedRows??result.rows.length};}};
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema'])
  await engine.exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 const original=record(),other=record('c2','B'),archived=record('archived','A',{arquivado:true});
 delete original.arquivado;
 const clients=[original,other,archived];
 assert.deepEqual(await bootstrapCanonicalClients({db,snapshot:snapshot(clients)}),{clients:3,archived:1,inserted:3});
 assert.deepEqual(await bootstrapCanonicalClients({db,snapshot:snapshot(clients)}),{clients:3,archived:1,inserted:0});
 await assert.rejects(bootstrapCanonicalClients({db,snapshot:snapshot([record('c1','A',{nome:'Alterado'}),other,archived])}),/target_snapshot_conflict/);
 await db.query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',['staff-a','test@example.invalid','scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64)]);
 await db.query("INSERT INTO nextos_auth.membership VALUES ('staff-a','A','commercial',true)");
 const token='T'.repeat(43);
 await db.query("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity",[createHash('sha256').update(token).digest('hex')]);
 await db.query("INSERT INTO nextos_read_model.staff_client_grant VALUES ('A','staff-a')");
 await db.query("INSERT INTO nextos_native.crm_write_grant VALUES ('A','staff-a')");
 const events=[];
 const tx=async fn=>{await db.query('BEGIN');try{const r=await fn(db);await db.query('COMMIT');return r;}catch(e){await db.query('ROLLBACK');throw e;}};
 const service=createClientEditor({withTransaction:tx,key:Buffer.alloc(32,3),record:async e=>events.push(e)});
 const input={token,companyId:'A',clientId:'c1'};
 await assert.rejects(service.read(input),/access_denied/);
 await db.query("UPDATE nextos_native.crm_gate SET write_ready=true WHERE company_id='A'");
 const first=await service.read(input);assert.equal(first.revision,'1');assert.equal(first.data.email,original.email);assert.equal(first.data.driveFolderId,undefined);
 await assert.rejects(service.read({...input,clientId:'archived'}),/access_denied/);
 await assert.rejects(service.read({...input,companyId:'B',clientId:'c2'}),/access_denied/);
 const command={...input,revision:'1',commandId:randomUUID(),patch:{nome:'Nome corrigido'}};
 const result=await service.save(command);assert.deepEqual(result,{revision:'2',replayed:false});
 assert.deepEqual(await service.save(command),{revision:'2',replayed:true});
 await assert.rejects(service.save({...command,patch:{nome:'Outro nome'}}),/command_conflict/);
 await assert.rejects(service.save({...command,commandId:randomUUID()}),/revision_conflict/);
 const row=(await db.query("SELECT payload,revision::text AS revision FROM nextos_native.client WHERE client_id='c1'")).rows[0];
 assert.equal(Object.hasOwn(row.payload,'arquivado'),false);
 assert.equal(row.payload.nome,'Nome corrigido');assert.equal(row.payload.cpf,original.cpf);assert.equal(row.payload.driveFolderId,original.driveFolderId);
 assert.equal((await db.query("SELECT display_name FROM nextos_read_model.client_summary WHERE client_id='c1'")).rows[0].display_name,'Nome corrigido');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.crm_command')).rows[0].n,1);
 const audit=(await db.query('SELECT * FROM nextos_native.crm_command')).rows;
 for(const secret of [original.email,original.cpf,token,'Nome corrigido','staff-a'])assert.ok(!JSON.stringify([audit,events.filter(e=>e.actorId===undefined)]).includes(secret));
 // A divergent projection aborts the entire canonical update and its receipt.
 await db.query("UPDATE nextos_read_model.client_summary SET display_name='Divergente' WHERE client_id='c1'");
 await assert.rejects(service.save({...command,revision:'2',commandId:randomUUID(),patch:{nome:'Nao salvar'}}),/crm_unavailable/);
 assert.equal((await service.read(input)).data.nome,'Nome corrigido');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM nextos_native.crm_command')).rows[0].n,1);
});
