import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {institutionalIngressRule} from './native-institutional-ingress.mjs';
import {renderInstitutionalQaTraefik} from './native-institutional-traefik-qa.mjs';

const host='www.nextflowss.com';
const path=fileURLToPath(new URL('./native-institutional-traefik-qa.mjs',import.meta.url));
const run=(...args)=>spawnSync(process.execPath,[path,...args],{encoding:'utf8'});

test('does not emit a fragment by default or allow an arbitrary host, port or implicit activation',()=>{
 assert.equal(renderInstitutionalQaTraefik({host,upstreamPort:52000}),null);
 for(const p of [0,443,49151,'52000',52000.1,65536,null,undefined])
  assert.throws(()=>renderInstitutionalQaTraefik({enabled:true,host,upstreamPort:p}),/LOOPBACK_PORT_INVALID/);
 assert.throws(()=>renderInstitutionalQaTraefik({enabled:'true',host,upstreamPort:52000}),/INGRESS_INVALID/);
 assert.throws(()=>renderInstitutionalQaTraefik({enabled:true,host:'external.example',upstreamPort:52000}),/INGRESS_INVALID/);
});

test('emits one exact QA router, verified loopback upstream and credential removal',()=>{
 const config=renderInstitutionalQaTraefik({enabled:true,host,upstreamPort:52000});
 const rule=config.match(/^  rule = (.*)$/m)?.[1];
 assert.ok(rule);
 assert.equal(JSON.parse(rule),institutionalIngressRule({enabled:true,host}));
 assert.match(config,/entryPoints = \["nextos-institutional-qa"\]/);
 assert.match(config,/^\[http\.routers\.nextos-institutional-qa\.tls\]$/m);
 assert.equal((config.match(/^\[http\.routers\./gm)||[]).length,2);
 assert.match(config,/url = "https:\/\/127\.0\.0\.1:52000"/);
 assert.match(config,/serverName = "www\.nextflowss\.com"/);
 assert.match(config,/^  insecureSkipVerify = false$/m);
 assert.match(config,/rootCAs = \["\/run\/nextos-institutional-qa\/root-ca\.pem"\]/);
 for(const key of ['Cookie','Authorization','Proxy-Authorization','Set-Cookie'])
  assert.ok(config.includes(JSON.stringify(key)+' = ""'),key);
 assert.doesNotMatch(config,/PathPrefix|websecure|certResolver|priority|health\/ready|\/entrar|auth\/callback|\/portal|\/next-os\x60/);
});

test('CLI emits only after explicit QA intent with canonical host and strict numeric port',()=>{
 for(const args of [[host,'52000'],['--isolated-qa',host,'50000abc'],['--isolated-qa','example.invalid','52000'],['--isolated-qa',host,'52000','extra']]){
  const result=run(...args);
  assert.equal(result.status,2);
  assert.equal(result.stdout,'');
 }
 const result=run('--isolated-qa','nextflowss.com','65535');
 assert.equal(result.status,0);
 assert.equal(result.stderr,'');
 assert.match(result.stdout,/serverName = "nextflowss\.com"/);
 assert.match(result.stdout,/url = "https:\/\/127\.0\.0\.1:65535"/);
});
