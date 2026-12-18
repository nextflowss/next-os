import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonicalDriveConsentRedirect} from './native-drive-consent-http.mjs';
import {PGlite} from '@electric-sql/pglite';
import {exerciseNativeDriveConsent} from './native-drive-consent-qa.mjs';
test('separate Drive callback stages only expected admin, browser, account and minimum scope; replay and expiry denied',async()=>{
 const db=new PGlite();
 const q=(text,params)=>params?db.query(text,params):text.startsWith('BEGIN;')?db.exec(text):db.query(text);
 try{await exerciseNativeDriveConsent(q);}finally{await db.close();}
});
test('WWW isolates Drive authorization and exchange on matching canonical host',async()=>{
 const db=new PGlite(),origin='https://www.nextflowss.com';
 const q=(text,params)=>params?db.query(text,params):text.startsWith('BEGIN;')?db.exec(text):db.query(text);
 try{await exerciseNativeDriveConsent(q,{origin,configuredRedirect:origin+'/oauth/google/callback'});}
 finally{await db.close();}
});
test('Drive callback is strictly pinned to configured workspace host and not derived from any request',()=>{
 const apex='https://nextflowss.com',www='https://www.nextflowss.com',path='/oauth/google/callback';
 assert.equal(canonicalDriveConsentRedirect(apex),apex+path);
 assert.equal(canonicalDriveConsentRedirect(www,www+path),www+path);
 for(const [origin,redirect] of [[www,undefined],[www,apex+path],[apex,www+path],[www,www+path+'/'],
   [www,www+path+'#'],[www,www+path+'?x'],[www,www+'/auth/callback/google'],[www,'https://www.nextflowss.com:443'+path],
   ['https://sub.nextflowss.com','https://sub.nextflowss.com'+path],['http://www.nextflowss.com',www+path]])
  assert.throws(()=>canonicalDriveConsentRedirect(origin,redirect),/Exact registered/);
});
