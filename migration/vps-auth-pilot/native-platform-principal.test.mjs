import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createPrincipalContextReader,createGooglePrincipalSessionIssuer,createGooglePrincipalReservationCheck} from './native-platform-principal.mjs';
const token='a'.repeat(43), companyId='fixture-company-A';

test('the trusted read adapter passes only the token digest and exact tenant',async()=>{
 const calls=[];
 const reader=createPrincipalContextReader({pool:{async query(...args){calls.push(args);return {rows:[{allowed:true}]};}}});
 assert.equal(await reader({sessionToken:token,companyId}),true);
 assert.deepEqual(calls,[['SELECT nextos_platform.can_read_principal_context($1,$2) AS allowed',
  [createHash('sha256').update(token).digest('hex'),companyId]]]);
});
test('no caller role or company flag can substitute for the verified session',async()=>{
 let calls=0;
 const reader=createPrincipalContextReader({pool:{async query(){calls++;return {rows:[{allowed:false}]};}}});
 assert.equal(await reader({companyId,role:'admin',isPlatformAdmin:true}),false);
 assert.equal(await reader({sessionToken:token,companyId:'invalid/tenant'}),false);
 assert.equal(calls,0);
 assert.equal(await reader({sessionToken:token,companyId,role:'admin',isPlatformAdmin:true}),false);
 assert.equal(calls,1);
});
test('fail closed if the proof service is unavailable or malformed',async()=>{
 for(const rows of [undefined,[],[{allowed:'true'}],[{allowed:true},{allowed:true}]]){
  const reader=createPrincipalContextReader({pool:{async query(){return {rows};}}});
  assert.equal(await reader({sessionToken:token,companyId}),false);
 }
 const unavailable=createPrincipalContextReader({pool:{async query(){throw Error('db unavailable');}}});
 assert.equal(await unavailable({sessionToken:token,companyId}),false);
});
test('candidate DDL has no seeds or service grants and requires bounded Google session proof',async()=>{
 const sql=await readFile(new URL('native-platform-principal.sql',import.meta.url),'utf8');
 assert.doesNotMatch(sql,/^\s*GRANT\s/im);
 assert.doesNotMatch(sql,/^\s*INSERT\s+INTO\s+nextos_platform\.principal_grant/im);
 assert.match(sql,/WHERE revoked_at IS NULL/);
 assert.match(sql,/f\.issuer='https:\/\/accounts\.google\.com'/);
 assert.match(sql,/s\.credential_version=proof\.credential_version/);
 assert.match(sql,/i\.credential_version=s\.credential_version/);
 assert.match(sql,/now\(\)\+interval '15 minutes'/);
 assert.match(sql,/REVOKE ALL ON FUNCTION/);
});

test('public renewal uses only the recurrent SQL API, never the activation issuer',async()=>{
 const grantId='00000000-0000-4000-8000-000000000001';
 const calls=[];
 const pool={async query(sql,params){calls.push([sql,params]);return {rows:[{granted:true,reserved:true}]};}};
 const issuer=createGooglePrincipalSessionIssuer({pool,grantId,renewalOnly:true});
 const reserve=createGooglePrincipalReservationCheck({pool,grantId,renewalOnly:true});
 const claims={issuer:'https://accounts.google.com',subject:'fixture-only'};
 assert.equal(await issuer({...claims,tokenHash:'a'.repeat(64),expires:Date.now()+60000}),true);
 assert.equal(await reserve(claims),true);
 assert.match(calls[0][0],/\.issue_renewal_google_principal_session\(/);
 assert.match(calls[1][0],/\.is_renewal_google_principal\(/);
 assert.ok(calls.every(([,args])=>args[0]===grantId));
});
