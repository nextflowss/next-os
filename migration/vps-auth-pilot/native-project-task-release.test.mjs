import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validProjectTaskNomination,projectTaskReleaseDatabase} from './native-project-task-release.mjs';
import {parsePrivateSettings,createPrivateHandler} from './native-private-runtime.mjs';
const projectTaskLifecycleAuthorization={companyId:'org',identityId:'actor',profileId:'profile',projectId:'project',profileDigest:'a'.repeat(64)};
const valid={database:projectTaskReleaseDatabase,port:18462,googleOnly:true,projectTaskLifecycleAuthorization};

test('only an explicit root nomination and the exact operational database configure task release',()=>{
 assert.equal(validProjectTaskNomination(projectTaskLifecycleAuthorization),true);
 assert.equal(validProjectTaskNomination({...projectTaskLifecycleAuthorization,any:true}),false);
 assert.equal(validProjectTaskNomination({...projectTaskLifecycleAuthorization,profileDigest:'A'.repeat(64)}),false);
 assert.equal(validProjectTaskNomination({...projectTaskLifecycleAuthorization,projectId:'*'}),false);
 assert.equal(parsePrivateSettings({database:projectTaskReleaseDatabase,port:18462}).projectTaskLifecycleAuthorization,undefined);
 assert.deepEqual(parsePrivateSettings(valid).projectTaskLifecycleAuthorization,projectTaskLifecycleAuthorization);
 for(const unsafe of [{googleOnly:false},{database:'nextos_migration_other'},{firstAccess:true},{salesPreview:true},
  {salesSandbox:true},{privatePlatformActivation:true},{projectTaskLifecycleAuthorization:true}])
  assert.throws(()=>parsePrivateSettings({...valid,...unsafe}),/CONFIG_INVALID/);
});

test('handler refuses the wrong site, account lane or connected database before startup',async()=>{
 const query=async()=>({rows:[{database:'nextos_migration_other'}]});
 const cfg={origin:'https://www.nextflowss.com',googleOnly:true,projectTaskLifecycleAuthorization,pools:{operational:{query}}};
 await assert.rejects(createPrivateHandler(cfg),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({...cfg,origin:'https://nextflowss.com'}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({...cfg,firstAccess:true}),/CONFIG_INVALID/);
 await assert.rejects(createPrivateHandler({...cfg,googleOnly:false}),/CONFIG_INVALID/);
});
