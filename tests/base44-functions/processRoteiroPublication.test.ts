import {handleRequest} from "../../base44/functions/processRoteiroPublication/handler.ts";
function assert(value:unknown,message="Falhou") {if(!value)throw new Error(message);}
function equals(a:unknown,b:unknown){assert(JSON.stringify(a)===JSON.stringify(b),`Esperado ${JSON.stringify(b)}, recebido ${JSON.stringify(a)}`);}
function setup(failProductionOnce=false){
 const empresa_id="empresa-teste";
 const job:any={id:"job-1",empresa_id,cliente_id:"cliente-1",ciclo_mensal_id:"ciclo-1",
  conversa_id:"conversa-1",geracao_id:"geracao-1",owner_user_id:"user-1",owner_email:"admin@teste.com",
  pdf_cliente_source_url:"private://documents/client.pdf",pdf_producao_source_url:"private://documents/production.pdf",
  roteiros_json:JSON.stringify([{num:1,titulo:"Video de teste",legenda:"Legenda nova",takes:[{fala:"Fala"}]}]),
  marcador_aprovacao:"__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:teste",status:"pending",tentativas:0};
 const messages:any[]=[];
 const piece:any={id:"piece-1",empresa_id,cliente_id:"cliente-1",ciclo_mensal_id:"ciclo-1",
  nome_peca:"Vídeo 1",tipo_de_peca:"reels",status_da_peca:"producao"};
 const calls:any[]=[];
 const saveRoles:string[]=[];
 let fail=failProductionOnce;
 const entities={
  RoteiroPublicacaoJob:{
   filter:async(q:any)=>job.status===q.status?[job]:[],
   update:async(id:string,patch:any)=>{assert(id===job.id);Object.assign(job,patch);return job;},
  },
  CicloMensal:{get:async()=>({id:"ciclo-1",empresa_id,cliente_id:"cliente-1",driveFolderId:"month-folder",driveRoteirosFolderId:"script-folder"})},
  ConversaIA:{get:async()=>({id:"conversa-1",empresa_id,cliente_id:"cliente-1",ciclo_mensal_id:"ciclo-1"}),
   update:async(_id:string,patch:any)=>{calls.push({kind:"conversa",patch});return patch;}},
  RoteiroGeracao:{get:async()=>({id:"geracao-1",empresa_id,conversa_id:"conversa-1",cliente_id:"cliente-1",ciclo_mensal_id:"ciclo-1"})},
  PecaConteudo:{filter:async()=>[piece],update:async(_id:string,patch:any)=>{Object.assign(piece,patch);return piece;}},
  MensagemIA:{filter:async()=>messages,create:async(patch:any)=>{messages.push(patch);return {id:"marker-1",...patch};}},
 };
 const savePdf=async(req:Request)=>{
   const form=await req.formData();
   const role=String(form.get("fileRole"));
   saveRoles.push(role);
   if(role==="producao" && fail){fail=false;return Response.json({error:"Drive falhou"},{status:503});}
   return Response.json({ok:true,fileId:`file-${role}`,webViewLink:`https://drive.google.com/file/d/${role}/view`});
 };
 const fetchImpl:typeof fetch=async()=>new Response("%PDF-test",{status:200});
 const client:any={asServiceRole:{entities,integrations:{Core:{CreateFileSignedUrl:async()=>({signed_url:"https://storage.googleapis.com/base44-test/pdf"})}}},cleanup:()=>undefined};
 const run=async()=>handleRequest(new Request("https://nextos.local/process"),{createClient:()=>client,savePdf:savePdf as any,fetch:fetchImpl});
 return {job,messages,piece,saveRoles,calls,run};
}
Deno.test("publicacao em fila termina no servidor sem depender de estado do navegador",async()=>{
 const s=setup();
 const result=await s.run();
 equals(result.status,200);
 equals(s.job.status,"completed");
 equals(s.saveRoles,["cliente","producao"]);
 equals(s.messages.length,1);
 equals(s.piece.roteiro_drive_url,"https://drive.google.com/file/d/producao/view");
 equals(s.piece.legenda_pronta,"Legenda nova");
 await s.run();
 equals(s.messages.length,1);
 equals(s.saveRoles.length,2);
});
Deno.test("interrupcao durante PDF producao preserva primeiro arquivo e retoma sem duplicar",async()=>{
 const s=setup(true);
 await s.run();
 equals(s.job.status,"failed");
 equals(s.job.pdf_cliente_drive_file_id,"file-cliente");
 equals(s.messages.length,0);
 s.job.status="pending";
 await s.run();
 equals(s.job.status,"completed");
 equals(s.saveRoles,["cliente","producao","producao"]);
 equals(s.messages.length,1);
});
