import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {checkNativeLoginSession,nativePasswordLogin,listNativeSocialProviders,startNativeSocialProvider,readNativeLoginOptions,startNativeFirstAccess,startNativePlatformPrincipal} from './native-login-client.mjs';
import {createNativeLoginUi} from './native-login-ui.mjs';

const origin='https://nextflowss.com';
const result=(status,data={})=>({status,json:async()=>data});
test('uses only the audited password endpoint and browser same-origin cookie storage',async()=>{
  const calls=[];
  const attempt=await nativePasswordLogin(' teste@example.invalid ','test-password',{transport:async(...args)=>{
    calls.push(args);return result(200,{authenticated:true});
  }});
  assert.equal(attempt,'authenticated');
  const [[path,opts]]=calls;
  assert.equal(path,'/pilot/staff/login');
  assert.equal(opts.method,'POST');
  assert.equal(opts.credentials,'same-origin');
  assert.equal(opts.cache,'no-store');
  assert.equal(opts.redirect,'error');
  assert.deepEqual(JSON.parse(opts.body),{email:'teste@example.invalid',password:'test-password'});
});
test('wrong password, limiter, bad response and network failure cannot look authenticated',async()=>{
  for(const [r,expected] of [[result(401),'invalid_credentials'],[result(429),'rate_limited'],[result(200,{authenticated:1}),'unavailable'],[result(503),'unavailable']]){
    assert.equal(await nativePasswordLogin('test@example.invalid','test',{transport:async()=>r}),expected);
  }
  assert.equal(await nativePasswordLogin('test@example.invalid','test',{transport:async()=>{throw Error('offline');}}),'unavailable');
  assert.equal(await nativePasswordLogin('test@example.invalid','á'.repeat(129),{transport:async()=>{throw Error('not reached');}}),'invalid_input');
});
test('checks only a positive workspaces response before sending an existing session to the panel',async()=>{
  for(const [r,yes] of [[result(200,{workspaces:[]}),true],[result(200,{workspaces:1}),false],[result(403,{workspaces:[]}),false]]){
    assert.equal(await checkNativeLoginSession({transport:async(path,opts)=>{
      assert.equal(path,'/api/v1/staff/workspaces');assert.equal(opts.method,'GET');return r;
    }}),yes);
  }
});
test('native login serves only fixed local assets over HTTPS and does not intercept API requests',()=>{
  const ui=createNativeLoginUi({origin,assets:{html:'<!doctype html>',js:'console.log(1)',css:'body{}'}});
  function request(url,method='GET',host='nextflowss.com'){
    const r={};ui({url,method,socket:{encrypted:true},headers:{host}},{writeHead(status,headers){Object.assign(r,{status,headers});},end(body){r.body=body;}});
    return r;
  }
  assert.equal(request('/entrar').status,200);
  assert.equal(request('/entrar').headers['Cache-Control'],'no-store');
  assert.match(request('/entrar').headers['Content-Security-Policy'],/frame-ancestors 'none'/);
  assert.equal(request('/entrar-ui/login.css','HEAD').body,undefined);
  assert.equal(request('/entrar-ui/login.js','POST').status,405);
  assert.equal(request('/entrar','GET','unexpected.invalid').status,403);
  assert.equal(request('/entrar-ui/login.js?q=1').status,404);
  assert.equal(request('/pilot/staff/login').status,404);
  assert.throws(()=>createNativeLoginUi({origin,assets:{html:'only'}}),/Incomplete/);
});
test('candidate and legacy login share the original presentation source and branded responsive layout',()=>{
  const read=rel=>readFileSync(new URL(rel,import.meta.url),'utf8');
  const layout=read('../../src/pages/EntrarOSLayout.jsx');
  assert.match(layout,/lg:grid-cols-\[1fr_460px\]/);
  assert.match(layout,/NEXT_OS_WORDMARK/);
  assert.match(layout,/Bem-vindo de volta/);
  assert.match(layout,/Um produto NEXT/);
  assert.doesNotMatch(layout,/base44|AuthContext/);
  assert.match(read('../../src/pages/EntrarOS.jsx'),/EntrarOSLayout/);
  assert.match(read('./login/entry.jsx'),/EntrarOSLayout/);
  assert.doesNotMatch(read('./login/entry.jsx'),/base44|sessionStorage|localStorage/);
});

test('social options come from configured server and redirect only to fixed provider endpoints',async()=>{
 assert.deepEqual(await listNativeSocialProviders({transport:async()=>result(200,{providers:['google','apple','unknown','google']})}),['google']);
 for(const disabled of ['apple','microsoft']) assert.equal(await startNativeSocialProvider(disabled,{transport:async()=>{throw Error('must not call');}}),null);
 const expected='https://accounts.google.com/o/oauth2/v2/auth?state=example';
 assert.equal(await startNativeSocialProvider('google',{transport:async(path,opts)=>{
  assert.equal(path,'/auth/start/google');assert.equal(opts.method,'POST');assert.equal(opts.credentials,'same-origin');return result(200,{authorizeUrl:expected});
 }}),expected);
 for(const url of ['https://attacker.invalid/','https://accounts.google.com.attacker.invalid/o/oauth2/v2/auth','http://accounts.google.com/o/oauth2/v2/auth','https://accounts.google.com/other'])
  assert.equal(await startNativeSocialProvider('google',{transport:async()=>result(200,{authorizeUrl:url})}),null);
});

test('first access appears only when configured and sends the invitation only in a same-origin POST',async()=>{
 assert.deepEqual(await readNativeLoginOptions({transport:async()=>result(200,{firstAccess:true,providers:[]})}),{firstAccess:false,providers:[]});
 assert.deepEqual(await readNativeLoginOptions({transport:async()=>result(200,{firstAccess:true,providers:['google']})}),{firstAccess:true,providers:['google']});
 const ui=readFileSync(new URL('./login/entry.jsx',import.meta.url),'utf8');
 assert.match(ui,/Primeiro acesso/);
 assert.match(ui,/Código do convite da empresa/);
 assert.match(ui,/firstAccess &&/);
 assert.doesNotMatch(ui,/localStorage|sessionStorage/);
 const invitation='QA-A.'+'a'.repeat(43);
 for(const input of ['x',invitation+'\n'])assert.equal(await startNativeFirstAccess(input,{transport:async()=>assert.fail('must not send malformed input')}),null);
 const valid='https://accounts.google.com/o/oauth2/v2/auth?state=fixture';
 assert.equal(await startNativeFirstAccess(invitation,{transport:async(path,opts)=>{
  assert.equal(path,'/auth/first-access/google');
  assert.equal(opts.method,'POST');
  assert.equal(opts.credentials,'same-origin');
  assert.equal(opts.cache,'no-store');
  assert.deepEqual(JSON.parse(opts.body),{invitation});
  return result(200,{authorizeUrl:valid});
 }}),valid);
 assert.equal(await startNativeFirstAccess(invitation,{transport:async()=>result(200,{authorizeUrl:'https://elsewhere.invalid/'})}),null);
});


test('principal button capability is explicit and the client only takes the dedicated Google path',async()=>{
 const calls=[];
 const transport=async(path,options)=>{
  calls.push([path,options]);
  if(path==='/auth/providers')return result(200,{providers:['google'],platformPrincipal:true});
  return result(200,{authorizeUrl:'https://accounts.google.com/o/oauth2/v2/auth?state=platform.example'});
 };
 assert.deepEqual(await readNativeLoginOptions({transport}),{providers:['google'],firstAccess:false,platformPrincipal:true});
 assert.deepEqual(await readNativeLoginOptions({transport:async()=>result(200,{providers:['google'],platformPrincipal:'true'})}),{providers:['google'],firstAccess:false});
 assert.deepEqual(await readNativeLoginOptions({transport:async()=>result(200,{providers:['apple'],platformPrincipal:true})}),{providers:[],firstAccess:false});
 assert.match(await startNativePlatformPrincipal({transport}),/^https:\/\/accounts[.]google[.]com\//);
 assert.equal(calls[1][0],'/auth/platform/start/google');
 assert.equal(calls[1][1].method,'POST');
 assert.equal(calls[1][1].body,undefined);
 assert.equal(await startNativePlatformPrincipal({transport:async()=>result(200,{authorizeUrl:'https://invalid.example/auth'})}),null);
});

test('Google-only marks the server-rendered document before JavaScript and refuses a stale bundle',()=>{
  const html='<!doctype html><html lang="pt-BR" data-staff-login-policy="native-v1"><body></body></html>';
  const js="const mode=document.documentElement.dataset.staffLoginPolicy==='google-only';";
  const assets={html,js,css:'body{}'};
  const render=(googleOnly)=>{
    let content;
    createNativeLoginUi({origin,assets,googleOnly})({url:'/entrar',method:'GET',socket:{encrypted:true},headers:{host:'nextflowss.com'}},
      {writeHead(status){assert.equal(status,200);},end(body){content=body.toString();}});
    return content;
  };
  assert.equal(render(false),html);
  assert.match(render(true),/<html [^>]*data-staff-login-policy="google-only">/);
  assert.doesNotMatch(render(true),/native-v1/);
  for(const stale of [{...assets,html:'<!doctype html><html lang="pt-BR"></html>'},{...assets,js:'console.log(1);'}])
    assert.throws(()=>createNativeLoginUi({origin,assets:stale,googleOnly:true}),/compatible native login/);
  const ui=readFileSync(new URL('./login/entry.jsx',import.meta.url),'utf8');
  assert.match(ui,/dataset\.staffLoginPolicy === 'google-only'/);
  assert.match(ui,/!googleOnly && \(expanded/);
  assert.match(ui,/if \(googleOnly \|\| submitLock\.current\) return/);
});
