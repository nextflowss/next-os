import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {validContractNoteNomination,normalizeContractNote,contractNoteDatabase,runContractNote} from './native-contract-note.mjs';
import {parsePrivateSettings,createPrivateHandler} from './native-private-runtime.mjs';

const contractNoteAuthorization={companyId:'org',identityId:'actor',profileId:'profile',contractId:'contract',profileDigest:'a'.repeat(64)};
const valid={database:contractNoteDatabase,port:18462,googleOnly:true,contractNoteAuthorization};
const base={operation:'update_contract_internal_note',empresaId:'org',id:'contract',note:'Revisar orçamento 📑',expectedRevision:'1',commandId:randomUUID()};

test('nominal release is default closed and rejected on other runtime modes and database',async()=>{
 assert.equal(validContractNoteNomination(contractNoteAuthorization),true);
 assert.deepEqual(parsePrivateSettings(valid).contractNoteAuthorization,contractNoteAuthorization);
 assert.equal(parsePrivateSettings({database:contractNoteDatabase,port:18462}).contractNoteAuthorization,undefined);
 for(const patch of [{database:'nextos_migration_other'},{googleOnly:false},{firstAccess:true},{privatePlatformActivation:true},{salesSandbox:true},{
  contractNoteAuthorization:{...contractNoteAuthorization,contractId:'*'}
 },{contractNoteAuthorization:{...contractNoteAuthorization,role:'admin'}}])
  assert.throws(()=>parsePrivateSettings({...valid,...patch}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({origin:'https://www.nextflowss.com',
 googleOnly:true,contractNoteAuthorization,pools:{operational:{query:async()=>({rows:[{database:'nextos_migration_other'}]})}}}),/CONFIG_INVALID/);
});

test('only exact note intents, a signed revision shape and UUID are accepted',()=>{
 normalizeContractNote(base);
 normalizeContractNote({...base,note:''});
 normalizeContractNote({operation:'get_contract_internal_note',empresaId:'org',id:'contract'});
 for(const patch of [{status_contrato:'encerrado'},{valor_mensal:400},{role:'admin'},{note:null},{note:'\uD800'},
  {note:'x'.repeat(16001)},{expectedRevision:'0'},{expectedRevision:'9223372036854775808'},
  {commandId:'native_contract_note:existing-command'},{operation:'command'}])
  assert.throws(()=>normalizeContractNote({...base,...patch}),/INVALID_CONTRACT_NOTE_REQUEST/);
});

test('an omitted nomination fails before the contract or SQL is accessed',async()=>{
 await assert.rejects(runContractNote({
  db:{query:async()=>assert.fail('should not query')},body:base,
 }),/CONTRACT_NOTE_UNAVAILABLE/);
});
