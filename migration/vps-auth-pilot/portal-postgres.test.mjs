import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { postgresPortal,statements } from './portal-postgres.mjs';

test('portal lookup uses a digest, reads only approved client PDFs and refuses missing grants', async () => {
  const rawLink='fixture-client-link';
  const scope={linkHash:createHash('sha256').update(rawLink).digest('hex'),empresaId:'A',clientId:'client-a',cycleId:'cycle-a',pinUpdatedAt:'8b36d0fa-00d5-41f2-92dc-d7354a0c43c2'};
  const seen=[];
  let approved=true, admitted=true;
  const {repository,admitPinAttempt}=postgresPortal({async query(sql,values){
    seen.push([sql,values]);
    return {rows:sql===statements.scope?[scope]:sql===statements.file?(approved?[{objectId:'client-pdf-fixture'}]:[]):admitted?[{attempted:5}]:[]};
  }}, async key=>{assert.equal(key,'client-pdf-fixture');return Buffer.from('fixture');});
  assert.deepEqual(await repository.activeScope(rawLink),scope);
  assert.equal((await repository.approvedClientPdf(scope)).toString(),'fixture');
  approved=false;
  assert.equal(await repository.approvedClientPdf(scope),null);
  assert.equal(await admitPinAttempt(rawLink),true);
  admitted=false;
  assert.equal(await admitPinAttempt(rawLink),false);
  assert.deepEqual(seen[0][1],[scope.linkHash]);
  assert.deepEqual(seen[1][1],[scope.linkHash,'A','client-a','cycle-a',scope.pinUpdatedAt]);
  assert.deepEqual(seen[3][1],[scope.linkHash]);
  assert.match(statements.file,/f.audience='client' AND f.approved/);
  assert.match(statements.attempt,/ON CONFLICT.*DO UPDATE/s);
});
