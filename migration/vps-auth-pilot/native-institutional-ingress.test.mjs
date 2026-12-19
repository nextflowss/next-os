import assert from 'node:assert/strict';
import test from 'node:test';
import {institutionalIngressPlan,institutionalIngressRule,prepareInstitutionalCandidate,tryInstitutionalCandidate} from './native-institutional-ingress.mjs';

test('off by default; no assets or route needed when disabled',async()=>{
 assert.equal(institutionalIngressPlan(),null);
 assert.equal(await prepareInstitutionalCandidate({dist:'/does/not/exist'}),null);
 assert.equal(tryInstitutionalCandidate(null,{url:'/'},{}),false);
});
test('routes canonical owner and exact public rules only; no auth data forwarded',()=>{
 for(const host of ['www.nextflowss.com','nextflowss.com']){
  const p=institutionalIngressPlan({enabled:true,host});
  assert.match(p.rule,new RegExp('^Host'+String.fromCharCode(92)+'('));
  assert.ok(p.rule.includes(host));
  assert.ok(p.rule.includes('Method(`GET`) || Method(`HEAD`)'));
  assert.ok(p.rule.includes('Path(`/`)'));
  assert.ok(!p.rule.includes('PathPrefix'));
  assert.deepEqual(p.upstream,{protocol:'https',serverName:host,insecureSkipVerify:false});
  assert.deepEqual(Object.keys(p.requestHeaderRemovals),['Authorization','Cookie','Proxy-Authorization']);
  assert.equal(p.responseHeaderRemovals['Set-Cookie'],'');
 }
 assert.throws(()=>institutionalIngressRule({enabled:true,host:'unreviewed.invalid'}),/INGRESS_INVALID/);
 assert.throws(()=>institutionalIngressRule({enabled:'true',host:'www.nextflowss.com'}),/INGRESS_INVALID/);
});
test('unowned routes, methods and dashboard health remain with existing handlers',()=>{
 const calls=[],candidate={surface:{handle(req){calls.push(req.url);}}};
 for(const url of ['/contato','/quiz','/entrar','/os','/auth/callback/google','/api/v1/public/sales','/health/ready',
  '/next-os','/portal','/acompanhar','/trabalhos/','/nextos-site/assets/file.svg','/nextos-site/assets/.js','/index.html'])
  assert.equal(tryInstitutionalCandidate(candidate,{url,method:'GET'},{}),false,url);
 for(const url of ['/','/sobre','/clientes','/trabalhos','/produtos','/nextos-site/assets/bundle-a1.css'])
  assert.equal(tryInstitutionalCandidate(candidate,{url,method:'GET'},{}),true,url);
 assert.equal(tryInstitutionalCandidate(candidate,{url:'/trabalhos',method:'POST'},{}),false);
 assert.equal(calls.length,6);
});
test('enabled candidate rejects incomplete reviewed assembly',async()=>{
 await assert.rejects(prepareInstitutionalCandidate({enabled:true,origin:'https://www.nextflowss.com'}),/INGRESS_INVALID/);
 await assert.rejects(prepareInstitutionalCandidate({enabled:true,origin:'https://unknown.invalid',dist:'/not-found'}),/INGRESS_INVALID/);
});
