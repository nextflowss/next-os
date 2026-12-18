import {readFileSync} from 'node:fs';
import {request} from 'node:https';
import assert from 'node:assert/strict';
const dir=process.argv[2];
const cert=readFileSync(dir+'/runtime/tls.pem');
const credentials=JSON.parse(readFileSync(dir+'/private/login.json','utf8'));
const origin='https://127.0.0.1:18443';
function call(path,{cookie,body}={}){
 return new Promise((resolve,reject)=>{
  const req=request(origin+path,{ca:cert,timeout:5000,method:body?'POST':'GET',
     headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})}},res=>{
       const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
     });
  req.on('timeout',()=>req.destroy(Error('Timeout')));
  req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
 });
}
let ready=false;
for(let i=0;i<25;i++){
 try{if((await call('/healthz')).status===200){ready=true;break;}}catch{}
 await new Promise(r=>setTimeout(r,500));
}
assert.ok(ready,'Private staging must be healthy');
assert.equal((await call('/portal')).status,200);
assert.equal((await call('/pilot/portal/client.pdf')).status,403);
const login=await call('/pilot/portal/pin',{body:{identifier:credentials.email,pin:credentials.pin}});
assert.equal(login.status,200);
const cookie=login.headers['set-cookie'].map(s=>s.split(';')[0]).join('; ');
const d=await call('/pilot/portal/contract',{cookie});
assert.equal(d.status,200);
assert.deepEqual(JSON.parse(d.bytes),{documentId:'demo-doc',version:'1',accepted:true,receiptAvailable:true});
for(const [url,name] of [['client.pdf','demo-script'],['contract.pdf?document=demo-doc','demo-contract'],['receipt.pdf?document=demo-doc','demo-receipt']]){
 const p=await call('/pilot/portal/'+url,{cookie});
 assert.equal(p.status,200);
 assert.deepEqual(p.bytes,readFileSync(dir+'/runtime/pdfs/'+name+'.pdf'));
}
assert.equal((await call('/pilot/portal/receipt.pdf?document=other-contract',{cookie})).status,404);
console.log('NEXTOS_STAGE_AUTH_AND_THREE_PDFS_PASS');
