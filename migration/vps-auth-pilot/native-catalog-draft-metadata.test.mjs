import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createNativeOperationalService} from './native-operational-service.mjs';
import {parsePrivateSettings,createPrivateHandler} from './native-private-runtime.mjs';
import {catalogDraftDatabase} from './native-catalog-draft-metadata.mjs';

const company='catalog-tenant-a',other='catalog-tenant-b',actor='catalog-admin',profileId='catalog-profile',id='catalog-draft-qa';
const token='D'.repeat(43),financeToken='F'.repeat(43);
const hash=value=>createHash('sha256').update(value).digest('hex');
const cmd=n=>`f934d8e5-0000-4000-8000-${String(n).padStart(12,'0')}`;
const base={empresaId:company,id};
const read={...base,operation:'get_catalog_draft_metadata'};
const write=(revision,n,data={especificacao:'Papel 200 g',resumo_comercial:'Observação interna'})=>
 ({...base,operation:'update_catalog_draft_metadata',commandId:cmd(n),expectedRevision:revision,data});

async function fixture(t){
 const pg=new PGlite();t.after(()=>pg.close());
 const query=async(sql,params)=>{const out=await pg.query(sql,params);return {...out,rowCount:out.affectedRows??out.rows.length};};
 const db={query};
 for(const name of ['schema','staff-projects-schema','staff-clients-schema','native-crm-schema','native-operational-schema','native-module-lifecycle-schema']){
  await pg.exec(await readFile(new URL('./'+name+'.sql',import.meta.url),'utf8'));
 }
 for(const c of [company,other])await query('INSERT INTO nextos_native.operational_company(company_id,payload,read_ready) VALUES($1,$2::jsonb,true)',
  [c,JSON.stringify({id:c,nome:'Empresa QA',status:'ativa',arquivado:false,plano:'start'})]);
 for(const [i,p,r,role,session,modules] of [[actor,profileId,'admin','admin',token,['catalogo','contratos']],['catalog-fin','catalog-fin-profile','finance','financeiro',financeToken,['financeiro']]]){
  const email=i+'@example.invalid',fixtureDigest='scrypt.v1.'+'a'.repeat(32)+'.'+'b'.repeat(64);
  await query('INSERT INTO nextos_auth.identity(id,email,password_hash,enabled) VALUES($1,$2,$3,true)',[i,email,fixtureDigest]);
  await query('INSERT INTO nextos_auth.membership VALUES($1,$2,$3,true)',[i,company,r]);
  await query('INSERT INTO nextos_native.operational_profile VALUES($1,$2,$3,$4::jsonb)',[company,i,p,JSON.stringify({id:p,empresa_id:company,user_id:i,email_normalizado:email,nome:i,status:'ativo',arquivado:false,papel:role,modulos_habilitados:modules,categorias_responsabilidade:[]})]);
  await query("INSERT INTO nextos_auth.session(token_hash,identity_id,credential_version,expires_at) SELECT $1,id,credential_version,now()+interval '1 hour' FROM nextos_auth.identity WHERE id=$2",[hash(session),i]);
 }
 const draft={id,empresa_id:company,nome_produto:'Rascunho gráfico QA',tipo_item:'produto',status:'rascunho',arquivado:false,visivel_no_site:false,destaque_site:false,
  especificacao:'Papel 180 g',resumo_comercial:'',preco:149.25,custo_interno:73.99,slug:'rascunho-grafico-qa',entregaveis:[],tarefas_padrao:''};
 for(const [tenant,item] of [[company,draft],[other,{...draft,empresa_id:other,preco:600}]])
  await query(`INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Catalogo',$2,$3::jsonb)`,[tenant,id,JSON.stringify(item)]);
 const profileDigest=(await query(`SELECT encode(sha256(convert_to(payload::text,'UTF8')),'hex') AS digest
  FROM nextos_native.operational_profile WHERE company_id=$1 AND identity_id=$2`,[company,actor])).rows[0].digest;
 const nomination={companyId:company,identityId:actor,profileId,itemId:id,profileDigest};
 let queue=Promise.resolve(), auditFails=false;
 const tx=fn=>{const p=queue.then(async()=>{
  await query('BEGIN');try{const out=await fn(db);await query('COMMIT');return out;}catch(error){await query('ROLLBACK');throw error;}
 });queue=p.catch(()=>{});return p;};
 const mk=authorization=>createNativeOperationalService({withTransaction:tx,key:Buffer.alloc(32,8),catalogDraftMetadataAuthorization:authorization,
  record:async()=>{if(auditFails)throw Error('synthetic audit outage');}});
 let execute=mk(undefined);
 const call=async(body,tok=token)=>{const res=await execute({body,token:tok});return {status:res.status,body:await res.json()};};
 const stored=async(tenant=company)=>(await query("SELECT payload,revision::text FROM nextos_native.operational_record WHERE company_id=$1 AND resource='Catalogo' AND record_id=$2",[tenant,id])).rows[0];
 return {query,draft,nomination,call,stored,execute:(body,tok)=>execute({body,token:tok}),setAuthorization:auth=>{execute=mk(auth);},setAudit:fail=>{auditFails=fail;}};
}

test('only a root-configured nominal private WWW catalog release can start',async()=>{
 const auth={companyId:company,identityId:actor,profileId,itemId:id,profileDigest:'a'.repeat(64)};
 const config={database:catalogDraftDatabase,port:18462,googleOnly:true,catalogDraftMetadataAuthorization:auth};
 assert.deepEqual(parsePrivateSettings(config).catalogDraftMetadataAuthorization,auth);
 assert.equal(parsePrivateSettings({...config,catalogDraftMetadataAuthorization:undefined}).catalogDraftMetadataAuthorization,undefined);
 for(const unsafe of [{googleOnly:false},{firstAccess:true},{database:'nextos_migration_other'},{salesPreview:true},{catalogDraftMetadataAuthorization:{...auth,itemId:'*'}}])
  assert.throws(()=>parsePrivateSettings({...config,...unsafe}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({origin:'https://nextflowss.com',googleOnly:true,catalogDraftMetadataAuthorization:auth}),/CONFIG_INVALID/);
});

test('nominal private catalog edits require the live admin, exact item, inactive site flags and no references',async t=>{
 const h=await fixture(t),before=await h.stored();
 assert.equal((await h.call(read)).status,503);
 h.setAuthorization(h.nomination);
 assert.equal((await h.call(read,financeToken)).status,403);
 assert.equal((await h.call({...read,empresaId:other})).status,403);
 assert.equal((await h.call({...read,id:'outro-item'})).status,403);
 assert.equal((await h.call({operation:'command',empresaId:company,resource:'Catalogo',action:'update',id,data:{preco:0}})).status,503);
 const current=await h.call(read);
 assert.equal(current.status,200);
 assert.deepEqual(current.body,{record:{id,especificacao:h.draft.especificacao,resumo_comercial:''},revision:'1'});
 assert.equal((await h.call({operation:'resolve_current_access',empresaId:company})).body.nativeCatalogDraftMetadataId,id);
 assert.equal((await h.call({operation:'resolve_current_access',empresaId:company},financeToken)).body.nativeCatalogDraftMetadataId,undefined);
 for(const bad of [{preco:0},{custo_interno:0},{status:'ativo'},{visivel_no_site:true},{descricao_operacional:'Op'},{especificacao:'x'.repeat(301)},{resumo_comercial:'zero\0'}])
  assert.equal((await h.call(write('1',5,bad))).status,400);
 for(const bad of [{status:'ativo'},{arquivado:true},{visivel_no_site:true},{destaque_site:true},{tipo_item:'servico'}]){
  await h.query("UPDATE nextos_native.operational_record SET payload=$3::jsonb WHERE company_id=$1 AND resource='Catalogo' AND record_id=$2",[company,id,JSON.stringify({...h.draft,...bad})]);
  assert.equal((await h.call(write('1',5))).body.code,'CATALOG_DRAFT_REVIEW_REQUIRED');
 }
 await h.query("UPDATE nextos_native.operational_record SET payload=$3::jsonb WHERE company_id=$1 AND resource='Catalogo' AND record_id=$2",[company,id,JSON.stringify(h.draft)]);
 const linked={empresa_id:company,id:'related-contract',produto_catalogo_id:id,status_contrato:'proposta'};
 await h.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Contrato',$2,$3::jsonb)",[company,linked.id,JSON.stringify(linked)]);
 assert.equal((await h.call(write('1',5))).body.code,'CATALOG_DRAFT_REVIEW_REQUIRED');
 assert.deepEqual(await h.stored(),before);
});

test('catalog draft metadata enforces revision, durable replay and atomically rolls back',async t=>{
 const h=await fixture(t),before=await h.stored(),foreign=await h.stored(other);
 h.setAuthorization(h.nomination);
 const created=await h.call(write('1',1)); assert.equal(created.status,200,JSON.stringify(created.body));
 assert.equal(created.body.revision,'2');
 assert.equal(created.body.auditRecorded,true);
 const replay=await h.call(write('1',1));assert.equal(replay.body.idempotentReplay,true);
 assert.equal((await h.call(write('1',1,{especificacao:'Alterou a intenção'}))).body.code,'CATALOG_DRAFT_REPLAY_CONFLICT');
 assert.equal((await h.call(write('1',2))).body.code,'CATALOG_DRAFT_STALE');
 h.setAudit(true);assert.equal((await h.call(write('2',3,{especificacao:'Falha auditoria'}))).status,503);h.setAudit(false);
 const next={...before.payload,especificacao:'Papel 200 g',resumo_comercial:'Observação interna'};
 const {payload,revision}=await h.stored(),{updated_date,...preserved}=payload;
 assert.equal(revision,'2');assert.ok(Number.isFinite(Date.parse(updated_date)));assert.deepEqual(preserved,next);
 assert.deepEqual(await h.stored(other),foreign);
 const ledger=(await h.query('SELECT resource,record_id,revision::text,fingerprint FROM nextos_native.module_lifecycle_command')).rows;
 assert.equal(ledger.length,1);assert.equal(ledger[0].resource,'Catalogo');assert.equal(ledger[0].record_id,id);assert.equal(ledger[0].revision,'2');
 assert.match(ledger[0].fingerprint,/^[a-f0-9]{64}$/);
 await h.query('UPDATE nextos_auth.membership SET enabled=false WHERE company_id=$1 AND identity_id=$2',[company,actor]);
 assert.equal((await h.call(write('1',1))).status,403);
});

test('stable catalog scope permits only actually private unlinked drafts and rechecks them on save',async t=>{
 const h=await fixture(t), second='other-eligible-draft', linked='linked-draft', visible='visible-draft', legacy='legacy-unknown-visibility';
 const {itemId,...scope}=h.nomination;
 assert.equal(itemId,id);
 const authorization={...scope,mode:'private-unlinked-product-drafts',operation:'update_catalog_draft_metadata'};
 const settings={database:catalogDraftDatabase,port:18462,googleOnly:true,catalogDraftMetadataAuthorization:authorization};
 assert.deepEqual(parsePrivateSettings(settings).catalogDraftMetadataAuthorization,authorization);
 for(const unsafe of [{...authorization,operation:'*'},{...authorization,itemId:'*'},{...authorization,mode:'catalog-all'}])
  assert.throws(()=>parsePrivateSettings({...settings,catalogDraftMetadataAuthorization:unsafe}),/CONFIG_INVALID/);
 h.setAuthorization(authorization);
 const put=async (key,payload)=>h.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Catalogo',$2,$3::jsonb)",[company,key,JSON.stringify({...h.draft,id:key,...payload})]);
 const link=async key=>h.query("INSERT INTO nextos_native.operational_record(company_id,resource,record_id,payload) VALUES($1,'Projeto',$2,$3::jsonb)",[company,'project-'+key,JSON.stringify({id:'project-'+key,empresa_id:company,produto_catalogo_id:key})]);
 await put(second,{}); await put(linked,{}); await put(visible,{visivel_no_site:true}); await put(legacy,{visivel_no_site:undefined}); await link(linked);
 const access={operation:'resolve_current_access',empresaId:company};
 const advertised=await h.call(access);
 assert.deepEqual(new Set(advertised.body.nativeCatalogDraftMetadataIds),new Set([id,second]));
 assert.equal(advertised.body.nativeCatalogDraftMetadataId,undefined);
 assert.equal((await h.call(access,financeToken)).body.nativeCatalogDraftMetadataIds,undefined);
 for(const bad of [linked,visible,legacy]) assert.equal((await h.call({...write('1',17),id:bad})).status,409);
 const accepted=await h.call({...write('1',22),id:second});
 assert.equal(accepted.status,200);
 assert.equal(accepted.body.revision,'2');
 await link(second);
 assert.equal((await h.call({...write('2',23),id:second})).status,409);
 assert.deepEqual((await h.call(access)).body.nativeCatalogDraftMetadataIds,[id]);
 assert.equal((await h.call({...write('1',24),empresaId:other})).status,403);
 assert.equal((await h.stored(other)).payload.preco,600);
});
