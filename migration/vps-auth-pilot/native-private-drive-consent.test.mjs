import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {openPrivateDriveConsent} from './native-private-drive-consent.mjs';

const database='nextos_migration_driveqa';
const staffGoogle={clientId:'staff.apps.googleusercontent.com',clientSecret:'synthetic-staff-secret'};
const google={clientId:'drive.apps.googleusercontent.com',clientSecret:'synthetic-drive-secret'};
function setup(options={}){
 const secrets=['db-drive_consent_state','db-drive_consent_vault','key-drive-consent-state','key-drive-consent-vault'];
 const input=Object.fromEntries(secrets.map(k=>[k,randomBytes(32).toString('hex')]));
 input['google-drive']=JSON.stringify(google);
 const pools=[],reads=[];
 class Pool {
  constructor(config){this.config=config;this.calls=[];this.closed=0;pools.push(this);}
  on(event){assert.equal(event,'error');}
  async query(sql,args){
   this.calls.push({sql,args});
   const eligible=options.ineligible!==this.config.user;
   return args===undefined?{rows:[{role:this.config.user,database,eligible}]}:
    {rows:[{permitted:options.unpermitted!==this.config.user}]};
  }
  async end(){this.closed++;}
 }
 const params={Pool,database,read:async(name,max)=>{reads.push([name,max]);return input[name];},staffGoogle};
 return {pools,reads,params,input,secrets};
}

test('Drive checks distinct socket roles, capabilities and encryption keys',async()=>{
 const s=setup(), result=await openPrivateDriveConsent(s.params);
 assert.equal(s.reads.length,5);
 assert.deepEqual(s.pools.map(p=>p.config.user),['nextos_app_drive_consent_state','nextos_app_drive_consent_vault']);
 for(const p of s.pools){
  assert.equal(p.config.host,'/run/nextos/postgres');
  assert.equal(p.calls.length,2);
  assert.match(p.calls[0].sql,/pg_auth_members/);
  assert.match(p.calls[1].sql,/has_column_privilege/);
  assert.match(p.calls[1].sql,/EXECUTE WITH GRANT OPTION/);
  assert.equal(p.calls[1].args[2],'nextos_drive_consent.stage_pending(text,text,text,text,text,text,bytea,bytea,bytea)');
 }
 assert.equal(result.statePool,s.pools[0]);assert.equal(result.vaultPool,s.pools[1]);
 assert.equal(result.statePool.calls[1].args[0],true);
 assert.equal(result.vaultPool.calls[1].args[0],false);
 assert.notDeepEqual(result.key,result.vaultKey);
 assert.equal(result.clientId,google.clientId);
 assert.equal(result.configuredRedirect,'https://nextflowss.com/oauth/google/callback');
 await result.close();
 assert.deepEqual(s.pools.map(p=>p.closed),[1,1]);
});
test('ordinary target, malformed secrets, and reused staff/key material fail before connection',async()=>{
 for(const mutate of [
  s=>{s.params.database='nextos';},
  s=>{s.input[s.secrets[1]]=s.input[s.secrets[0]];},
  s=>{s.input[s.secrets[0]]=null;},
  s=>{s.params.excluded=[s.input[s.secrets[2]]];},
  s=>{s.input['google-drive']=JSON.stringify({...google,clientSecret:staffGoogle.clientSecret});},
  s=>{s.input['google-drive']=JSON.stringify({...google,clientId:staffGoogle.clientId});},
  s=>{s.input['google-drive']=JSON.stringify({...google,redirect:'https://elsewhere.invalid'});},
  s=>{s.input['google-drive']=JSON.stringify({...google,redirectUri:'https://www.nextflowss.com/oauth/google/callback'});},
  s=>{s.params.origin='https://www.nextflowss.com';},
  s=>{s.params.origin='https://www.nextflowss.com';s.input['google-drive']=JSON.stringify({...google,redirectUri:'https://www.nextflowss.com/auth/callback/google'});},
  s=>{s.params.origin='https://www.nextflowss.com';s.input['google-drive']=JSON.stringify({...google,redirectUri:'https://www.nextflowss.com/oauth/google/callback?extra'});},
  s=>{s.input['google-drive']='{';}
 ]){
  const s=setup(); mutate(s);
  await assert.rejects(openPrivateDriveConsent(s.params),/PRIVATE_DRIVE_CONSENT_CONFIG_INVALID/);
  assert.equal(s.pools.length,0);
 }
});
test('WWW requires an explicitly approved same-host Drive callback; staff credentials remain separate',async()=>{
 const s=setup();
 s.params.origin='https://www.nextflowss.com';
 const redirectUri=s.params.origin+'/oauth/google/callback';
 s.input['google-drive']=JSON.stringify({...google,redirectUri});
 const result=await openPrivateDriveConsent(s.params);
 assert.equal(result.configuredRedirect,redirectUri);
 assert.equal(result.clientId,google.clientId);
 await result.close();
});
test('biased roles or unexpected DB privileges fail closed and close previously opened pools',async()=>{
 for(const options of [
  {ineligible:'nextos_app_drive_consent_state'},
  {unpermitted:'nextos_app_drive_consent_vault'}
 ]){
  const s=setup(options);
  await assert.rejects(openPrivateDriveConsent(s.params),/PRIVATE_DRIVE_CONSENT_ROLE_INVALID/);
  assert.ok(s.pools.every(p=>p.closed===1));
 }
});
