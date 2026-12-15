import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {exerciseNativeDriveConsent} from './native-drive-consent-qa.mjs';
test('separate Drive callback stages only expected admin, browser, account and minimum scope; replay and expiry denied',async()=>{
 const db=new PGlite();
 const q=(text,params)=>params?db.query(text,params):text.startsWith('BEGIN;')?db.exec(text):db.query(text);
 try{await exerciseNativeDriveConsent(q);}finally{await db.close();}
});
