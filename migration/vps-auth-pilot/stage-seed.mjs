import {randomUUID,randomBytes,randomInt,createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {derivedPortalLink,identifierDigest} from './identifier.mjs';
import {hashPortalPin} from '../../base44/shared/client-portal-security.ts';

const root=process.argv[2];
const pgPassword=readFileSync(join(root,'pg-admin'), 'utf8').trim();
if(!/^[0-9a-f]{48}$/.test(pgPassword))throw Error('Private seed environment required');
const identifierKey=randomBytes(32), portalKey=randomBytes(32).toString('hex'), dbPassword=randomBytes(24).toString('hex');
const email='homologacao@example.invalid', client='demo-nextos';
const pin=String(randomInt(1000,10000));
const nonce=randomUUID(),link=derivedPortalLink(identifierKey,nonce);
const digest=createHash('sha256').update(link).digest('hex'),pinHash=await hashPortalPin(pin,client,portalKey);
const file=(n,s)=>writeFileSync(join(root,n),s,{flag:'wx',mode:0o600});
file('runtime.json',JSON.stringify({origin:'https://127.0.0.1:18443',dbHost:'nextos-staging-db',dbPassword,portalKey,identifierKey:identifierKey.toString('hex')}));
file('login.json',JSON.stringify({email,pin}));
file('seed.sql', `BEGIN;
CREATE ROLE nextos_stage_read LOGIN PASSWORD '${dbPassword}';
GRANT CONNECT ON DATABASE nextos_stage TO nextos_stage_read;
GRANT USAGE ON SCHEMA nextos_portal_pilot TO nextos_stage_read;
GRANT SELECT ON nextos_portal_pilot.eligible_link,nextos_portal_pilot.file_binding,nextos_portal_pilot.login_identifier,nextos_portal_pilot.contract_snapshot,nextos_portal_pilot.contract_receipt TO nextos_stage_read;
GRANT SELECT,INSERT,UPDATE ON nextos_portal_pilot.pin_attempt TO nextos_stage_read;
 GRANT SELECT,INSERT,DELETE ON nextos_portal_pilot.portal_session TO nextos_stage_read;
INSERT INTO nextos_portal_pilot.access_link(link_hash,company_id,client_id,scope_type,scope_id,pin_hash,expires_at,enabled,access_starts_on,access_ends_on,contract_state)
 VALUES ('${digest}','demo','${client}','project','demo-project','${pinHash}',now()+interval '14 days',true,current_date,current_date+30,'ativo');
INSERT INTO nextos_portal_pilot.file_binding VALUES ('${digest}','demo','${client}','project','demo-project','client','demo-script',true);
INSERT INTO nextos_portal_pilot.login_identifier VALUES ('${identifierDigest(identifierKey,email)}','${nonce}','${digest}','demo','${client}','project','demo-project');
INSERT INTO nextos_portal_pilot.contract_snapshot VALUES ('demo-doc','${digest}','demo','${client}','project','demo-project','1',repeat('a',64),'issued','demo-contract');
INSERT INTO nextos_portal_pilot.contract_receipt VALUES ('demo-doc','1',repeat('a',64),'demo-receipt',now(),'demo-receipt');
COMMIT;
`);
mkdirSync(join(root,'pdfs'),{mode:0o755});
for(const [name,label] of [['demo-script','Roteiro de exemplo - Next OS'],['demo-contract','Contrato de exemplo - Next OS'],['demo-receipt','Comprovante de exemplo - Next OS']]){
  const stream='BT /F1 18 Tf 30 130 Td ('+label+') Tj ET\n';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 240] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream'];
  let pdf='%PDF-1.4\n';const offsets=[];
  objects.forEach((obj,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';});
  const start=Buffer.byteLength(pdf);
  file('pdfs/'+name+'.pdf',pdf+'xref\n0 6\n0000000000 65535 f \n'+offsets.map(v=>String(v).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
}
