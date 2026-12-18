import assert from 'node:assert/strict';
import test from 'node:test';
import {isCurrentCycleReconciliationWindow as allowed} from './native-cycle-current-window.mjs';

const cycle={empresa_id:'tenant',cliente_id:'client',contrato_id:'contract',periodo_inicio:'2026-12-18',periodo_fim:'2026-12-18'};
const contract={id:'contract',empresa_id:'tenant',cliente_id:'client',status_contrato:'ativo',arquivado:false,data_inicio:'2026-12-01',data_fim:'2027-01-01'};
const date=at=>new Date(at);
test('both endpoints inclusive, using the local day in São Luís',()=>{
 for(const [time,expected] of [['2026-12-18T02:59:59Z',false],['2026-12-18T03:00:00Z',true],
  ['2026-12-19T02:59:59Z',true],['2026-12-19T03:00:00Z',false]])
  assert.equal(allowed({cycle,contract,now:date(time)}),expected,time);
});
test('an active label never reopens an expired contract; malformed or missing periods fail closed',()=>{
 const now=date('2026-12-18T15:00:00Z');
 for(const row of [{data_fim:'2026-12-17'},{data_fim:'2026-12-99'},{data_fim:null},
  {data_inicio:'2026-02-29'},{data_fim:'2027-01-01T00:00:00Z'},{status_contrato:'pausado'},
  {status_contrato:'encerrado'},{arquivado:true},{cliente_id:'foreign'},{empresa_id:'other'},{id:'stale'}])
  assert.equal(allowed({cycle,contract:{...contract,...row},now}),false,JSON.stringify(row));
 assert.equal(allowed({cycle:{...cycle,periodo_inicio:'2026-12-19'},contract,now}),false);
 assert.equal(allowed({cycle,contract:null,now}),false);
 assert.equal(allowed({cycle,contract,now:new Date(NaN)}),false);
});

test('private production settings are off by default and require an exact nominal tuple',async()=>{
 const {parsePrivateSettings}=await import('./native-private-runtime.mjs');
 const settings={database:'nextos_migration_p0_20261216',port:18443,googleOnly:true};
 const nominated={companyId:'tenant',cycleId:'cycle',actorId:'actor',profileId:'profile'};
 assert.equal(parsePrivateSettings(settings).cycleReconciliationRelease,undefined);
 assert.deepEqual(parsePrivateSettings({...settings,cycleReconciliationRelease:nominated}).cycleReconciliationRelease,nominated);
 for(const settingsEdit of [{database:'nextos_migration_p0_other'},{firstAccess:true},{googleOnly:false},
  {salesSandbox:true},{salesPreview:true},{privatePlatformActivation:true},{cycleReconciliationRelease:{...nominated,anythingElse:true}},
  {cycleReconciliationRelease:{...nominated,actorId:'*'}}])
  assert.throws(()=>parsePrivateSettings({...settings,cycleReconciliationRelease:nominated,...settingsEdit}),/PRIVATE_RUNTIME_CONFIG_INVALID/);
});

test('multiple named cycle IDs preserve a single actor, profile and company with a frozen copied list',async()=>{
 const {parsePrivateSettings}=await import('./native-private-runtime.mjs');
 const settings={database:'nextos_migration_p0_20261216',port:18443,googleOnly:true};
 const release={companyId:'tenant',cycleIds:['one','two'],actorId:'actor',profileId:'profile'};
 const parsed=parsePrivateSettings({...settings,cycleReconciliationRelease:release}).cycleReconciliationRelease;
 assert.deepEqual(parsed,release);
 release.cycleIds[0]='unexpected';
 assert.deepEqual(parsed.cycleIds,['one','two']);
 assert.throws(()=>parsed.cycleIds.push('three'),TypeError);
 for(const broken of [
  {...release,cycleIds:[]},{...release,cycleIds:['one']},{...release,cycleIds:['one','one']},
  {...release,cycleIds:['one','*']},{...release,cycleIds:['one',null]},{...release,cycleIds:Array(2)},
  {...release,cycleIds:['one','two','three','four']},{...release,cycleIds:[{cycleId:'one'},'two']},
  {...release,cycleId:'one'},{...release,companyId:'*'}])
  assert.throws(()=>parsePrivateSettings({...settings,cycleReconciliationRelease:broken}),/PRIVATE_RUNTIME_CONFIG_INVALID/);
});
