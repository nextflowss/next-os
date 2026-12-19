// Real component, real native HTTPS transport, disposable PostgreSQL service.
// The UI entrypoint is mounted in a small QA-only page, not the production board.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:https';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {chromium} from './original-finance-browser-qa.mjs';
import {createNativeOperationalHttp} from './native-operational-http.mjs';

export async function checkCyclePieceInChromium({execute}) {
 const dir=await mkdtemp(join(tmpdir(),'nextos-cycle-piece-chromium-'));
 let server;
 try{
  const keyPath=join(dir,'key.pem'),certPath=join(dir,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
   '-addext','subjectAltName=DNS:localhost','-keyout',keyPath,'-out',certPath],{stdio:'ignore'});
  const [key,cert]=await Promise.all([readFile(keyPath),readFile(certPath)]);
  const bundle=await build({
   stdin:{contents:`import React from 'react';
   import {createRoot} from 'react-dom/client';
   import {NativeProjectPieceMetadata} from '@/features/os/pecas/NativeProjectPieceMetadata.jsx';
   const root=createRoot(document.getElementById('qa'));
   const saved=()=>root.render(React.createElement('p',null,'Salvamento confirmado'));
   root.render(React.createElement(NativeProjectPieceMetadata,{empresaId:'company-a',pieceId:'cycle-existing',cycleId:'cycle-live',onClose:()=>root.render(null),onSaved:saved}));`,
   resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false,jsx:'automatic',alias:{'@':join(process.cwd(),'src')},
   plugins:[{name:'qa-loopback-native-gateway',setup(b){
    b.onResolve({filter:/^@\/services\/base44\/function-gateway$/},()=>({path:'native',namespace:'qa-gateway'}));
    b.onLoad({filter:/^native$/,namespace:'qa-gateway'},()=>({contents:`
    export async function invokeNextOSBackendFunction(name,body){
     if(name!=='nextosAuthorizedData')throw Error('Only the native gateway is allowed');
     const res=await fetch('/api/v1/native/authorized-data',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
     const reply=await res.json();if(!res.ok)throw Object.assign(Error('QA command denied'),{code:reply.code});return reply;
    }`}));
   }}],
  });
  server=createServer({key,cert});
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  const origin='https://localhost:'+server.address().port;
  const native=createNativeOperationalHttp({origin,execute});
  server.on('request',(req,res)=>native(req,res,(r,out)=>{
   if(r.url==='/qa.js'){out.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});out.end(bundle.outputFiles[0].text);return;}
   if(r.url!=='/'){out.writeHead(404);out.end();return;}
   out.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'"});
   out.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main id="qa"></main><script src="/qa.js"></script>');
  }));
  const updated={tema_titulo:'Tema Chromium',legenda_pronta:'Legenda Chromium'};
  await chromium({origin,cert,chrome:'google-chrome',cookie:'__Host-nextos_staff='+'A'.repeat(43),run:async({send,viewport,wait,click,setField,byText})=>{
   const form='document.querySelector(\'[role="dialog"]\')';
   const field=selector=>'('+form+'?.querySelector('+JSON.stringify(selector)+'))';
   await viewport(1366,768);await send('Page.navigate',{url:origin+'/'});
   await wait(field('input')+'?.value==="Tema aprovado em QA"','canonical monthly piece from PostgreSQL');
   await setField(field('input'),updated.tema_titulo);
   await setField(field('textarea'),updated.legenda_pronta);
   const save=byText('Salvar tema e legenda',form);
   await wait('Boolean('+save+')&&!('+save+').disabled','ready for signed save');
   await click(save);await wait('document.body.textContent.includes("Salvamento confirmado")','monthly piece save confirmed');
   await viewport(390,844);await send('Page.reload',{ignoreCache:true});
   await wait(field('input')+'?.value==="Tema Chromium"&&'+field('textarea')+'?.value==="Legenda Chromium"','persisted monthly piece reopened on mobile');
  }});
  return updated;
 }finally{
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await rm(dir,{recursive:true,force:true});
 }
}
