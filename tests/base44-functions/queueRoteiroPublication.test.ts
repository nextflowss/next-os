import {handleRequest} from "../../base44/functions/queueRoteiroPublication/handler.ts";
import {withAccessEntities} from "./access-fixtures.ts";
function assert(v:unknown,msg="Assertion failed"):asserts v {if(!v)throw new Error(msg);}
function eq(a:unknown,b:unknown){assert(JSON.stringify(a)===JSON.stringify(b), `Expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);}
const company="empresa-teste";
function setup(){
 const user={id:"user-1",email:"admin@next.test",role:"admin"};
 const jobs:any[]=[];
 const entities=withAccessEntities({
  Cliente:{get:async()=>({id:"cliente-1",empresa_id:company})},
  CicloMensal:{get:async()=>({id:"ciclo-1",empresa_id:company,cliente_id:"cliente-1"})},
  ConversaIA:{get:async()=>({id:"conversa-1",empresa_id:company,cliente_id:"cliente-1",ciclo_mensal_id:"ciclo-1"})},
  RoteiroGeracao:{get:async()=>({id:"geracao-1",empresa_id:company,conversa_id:"conversa-1",ciclo_mensal_id:"ciclo-1",cliente_id:"cliente-1"})},
  RoteiroPublicacaoJob:{
    filter:async(q:any)=>jobs.filter(job=>job.empresa_id===q.empresa_id && job.job_key===q.job_key),
    get:async(id:string)=>jobs.find(job=>job.id===id)||null,
    create:async(patch:any)=>{const job={id:"job-1",...patch};jobs.push(job);return job;},
    update:async(id:string,patch:any)=>{const job=jobs.find(row=>row.id===id);Object.assign(job,patch);return job;},
  },
 },user,"admin");
 const client:any={auth:{me:async()=>user},asServiceRole:{entities},cleanup:()=>undefined};
 const call=(payload:any)=>handleRequest(new Request("https://nextos.local/queue",{
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),
 }),()=>client);
 const payload={action:"enqueue",clienteId:"cliente-1",cicloId:"ciclo-1",conversaId:"conversa-1",
  geracaoId:"geracao-1",jobKey:"a".repeat(64),videos:[{num:1,titulo:"Vídeo 1",takes:[{fala:"Olá"}]}],
  marker:"__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:abc",clientName:"Cliente",
  clientSource:"https://cdn.base44.app/client.pdf",productionSource:"https://cdn.base44.app/production.pdf"};
 return {call,payload,jobs};
}
Deno.test("fila persiste um job e retorna logo, sem executar Drive",async()=>{
 const s=setup();
 const response=await s.call(s.payload);
 eq(response.status,200);
 const body=await response.json();
 eq(body.jobId,"job-1");eq(body.queued,true);eq(s.jobs[0].status,"pending");
 const duplicate=await s.call(s.payload);
 eq(duplicate.status,200);eq(s.jobs.length,1);
 const status=await s.call({action:"status",jobId:"job-1"});
 eq((await status.json()).status,"pending");
});
Deno.test("impede URLs arbitrarias mesmo de usuario autenticado",async()=>{
 const s=setup();
 const response=await s.call({...s.payload,clientSource:"http://127.0.0.1/private"});
 eq(response.status,400);eq(s.jobs.length,0);
});
