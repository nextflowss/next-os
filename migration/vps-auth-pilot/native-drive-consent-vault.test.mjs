import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {exerciseNativeDriveVault} from './native-drive-consent-vault-qa.mjs';

test('Drive vault deposits a single encrypted pending authorization for a current company admin; ordinary teammates cannot set credentials or reuse another company’s account',async()=>{
 const db=new PGlite();
 const q=(s,params)=>params?db.query(s,params):s.startsWith('BEGIN;')||s.startsWith('CREATE ROLE')?db.exec(s):db.query(s);
 await q(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
 await q(await readFile(new URL('./native-drive-consent-state.sql',import.meta.url),'utf8'));
 const asVault={query:(s,params)=>db.transaction(async tx=>{await tx.query('SET LOCAL ROLE qa_drive_vault');return tx.query(s,params);})};
 try{await exerciseNativeDriveVault(q,asVault);}finally{await db.close();}
});
