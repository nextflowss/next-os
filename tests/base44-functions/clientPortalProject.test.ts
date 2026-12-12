import { handleRequest } from "../../base44/functions/cycleShare/handler.ts";
import { hashPortalPin } from "../../base44/shared/client-portal-security.ts";
import { encryptGoogleSecret } from "../../base44/shared/google-workspace.ts";
import { portalDateKey, portalProjectWindow, eligiblePortalTarget } from "../../base44/shared/client-portal-scope.ts";
function eq(actual: unknown, expected: unknown) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("Expected "+JSON.stringify(expected)+", received "+JSON.stringify(actual)); }
function mem(rows: any[] = []) {
  return { rows, get: async (id: string) => rows.find(r => r.id === id) || null,
    filter: async (q: any) => rows.filter(r => Object.entries(q).every(([k,v]) => r[k] === v)),
    create: async (d: any) => { const row = { ...d, id: "new-"+(rows.length+1) }; rows.push(row); return row; },
    update: async (id: string, d: any) => { const row = rows.find(r => r.id === id); if (!row) throw new Error("missing"); return Object.assign(row,d); },
    delete: async () => ({ ok:true }) };
}
Deno.test("prazo avulso mínimo, prazo longo e virada de dia em Fortaleza", () => {
  eq(portalProjectWindow({data_inicio:"2026-12-01",prazo:"2026-12-03"},{}, "2026-12-31")?.expiry,"2026-12-31");
  eq(portalProjectWindow({data_inicio:"2026-12-01",prazo:"2026-12-03"},{}, "2027-01-01"),null);
  eq(portalProjectWindow({data_inicio:"2026-12-01",prazo:"2027-03-01"},{}, "2027-03-01")?.expiry,"2027-03-01");
  eq(portalProjectWindow({data_inicio:"2026-12-01"},{}, "2026-11-30"),null);
  eq(portalDateKey(new Date("2027-01-01T02:59:59Z")),"2026-12-31");
});
Deno.test("portal avulso autentica sem ciclo, exibe apenas entregáveis reais e expira inclusive para sessão existente", async () => {
  const empresa_id = "tenant", cliente_id = "client", today = portalDateKey(), secret = "project-portal-test-key";
  Deno.env.set("NEXTOS_PORTAL_PIN_KEY",secret);
  const contract = { id:"contract", empresa_id, cliente_id, tipo_valor:"total", status_contrato:"ativo", data_inicio:today };
  const project = { id:"project", empresa_id, cliente_id, contrato_id:"contract", nome_projeto:"Projeto de teste", data_inicio:today, prazo:today, status:"em_andamento", pasta_drive:"https://drive.google.com/forbidden-root" };
  const own = { id:"piece", empresa_id, cliente_id, projeto_id:"project", nome_peca:"Entrega manual", status_da_peca:"aguardando_aprovacao", link_do_arquivo:"https://drive.google.com/file/d/abc/view" };
  const foreign = { ...own,id:"foreign",cliente_id:"other" };
  const credential = {id:"credential", empresa_id, cliente_id, pin_hash:await hashPortalPin("2468",cliente_id,secret),pin_updated_at:new Date().toISOString()};
  const e:any = { Cliente:mem([{id:cliente_id,empresa_id,email:"client@test.invalid",nome:"Contato de Teste",tipo_pessoa:"pj",nome_fantasia:"Empresa Cliente",razao_social:"Empresa Cliente Ltda",representante_legal_nome:"Maria Helena da Silva"}]), Contrato:mem([contract]), Projeto:mem([project]), CicloMensal:mem(), CycleShare:mem(), ClientPortalCredential:mem([credential]),
    Empresa:mem([{id:empresa_id,nome:"Empresa",status:"ativa"}]), Catalogo:mem(), AppConfig:mem(), Tarefa:mem(), PecaConteudo:mem([own,foreign]), Agenda:mem(), Financeiro:mem(), RoteiroGeracao:mem(), ContratoDocumento:mem([{id:"document",empresa_id,cliente_id,contrato_id:"contract",status_documento:"emitido",document_hash:"unchanged-hash",contratante_snapshot:{tipo_pessoa:"pj",nome_legal:"Empresa Cliente Ltda",nome_fantasia:"Empresa Cliente"}}]), ContratoAceiteEletronico:mem(), EventoSistema:mem(), NotificacaoLeitura:mem() };
  const invoke = async (data:any) => {const res = await handleRequest(new Request("https://portal.test",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}),()=>({auth:{me:async()=>null},asServiceRole:{entities:e}}));return {status:res.status,body:await res.json()};};
  const login=await invoke({operation:"portal_login",identifier:"client@test.invalid",pin:"2468"});
  eq(login.status,200);eq(e.CicloMensal.rows.length,0);eq(e.CycleShare.rows[0].project_id,"project");
  const auth={token:login.body.token,session:login.body.session,cycleId:"project:project"};
  const view=await invoke({operation:"public_view",...auth});
  eq(view.status,200);eq(view.body.cycle.kind,"project");eq(view.body.deliverables.map((x:any)=>x.id),["piece"]);eq(view.body.cycle.deliverablesFolderUrl,"");
  const document = await invoke({operation:"public_contract_document",...auth});
  eq(document.status,200);
  eq(document.body.suggestedSignerName,"Maria Helena da Silva");
  eq(document.body.contract.contratante_snapshot.nome_legal,"Empresa Cliente Ltda");
  eq(document.body.contract.document_hash,"unchanged-hash");
  eq((await invoke({operation:"public_contract_document",...auth,session:"invalid"})).status,401);
  e.Cliente.rows[0].representante_legal_nome="";
  eq((await invoke({operation:"public_contract_document",...auth})).body.suggestedSignerName,"Contato de Teste");
  e.Cliente.rows[0].nome="Empresa Cliente";
  eq((await invoke({operation:"public_contract_document",...auth})).body.suggestedSignerName,"");
  eq((await invoke({operation:"public_view",...auth,cycleId:"project:unknown"})).status,404);
  eq((await invoke({operation:"client_approve",...auth,pieceId:"foreign"})).status,404);
  eq((await invoke({operation:"client_approve",...auth,pieceId:"piece"})).status,200);
  eq(own.status_da_peca,"aprovado");
  project.data_inicio="2020-01-01";project.prazo="2020-01-02";contract.data_inicio="2020-01-01";
  eq((await invoke({operation:"portal_resume",...auth})).status,401);
  eq((await invoke({operation:"public_view",...auth})).status,404);
  eq((await invoke({operation:"client_approve",...auth,pieceId:"piece"})).status,404);
});
Deno.test("ciclo exige contrato ativo do mesmo cliente; projeto não aceita contrato recorrente", async () => {
  const c={id:"c",empresa_id:"a",cliente_id:"b",status_contrato:"ativo",tipo_valor:"mensal"};
  const raw={id:"cycle",empresa_id:"a",cliente_id:"b",contrato_id:"c",status_do_ciclo:"em_andamento"};
  const e={Contrato:mem([c]),CicloMensal:mem([raw]),Projeto:mem([{...raw,id:"p",data_inicio:"2026-01-01",prazo:"2026-02-01"}])};
  eq(Boolean(await eligiblePortalTarget(e,"cycle","a","b","2026-01-10")),true);
  eq(await eligiblePortalTarget(e,"project:p","a","b","2026-01-10"),null);
  c.status_contrato="encerrado";eq(await eligiblePortalTarget(e,"cycle","a","b","2026-01-10"),null);
  c.status_contrato="ativo";c.cliente_id="other";eq(await eligiblePortalTarget(e,"cycle","a","b","2026-01-10"),null);
});

Deno.test("portal avulso autenticado libera apenas pastas verificadas, confirma leitura e mantém o álbum inteiro", async()=>{
  const empresa_id="media-tenant",cliente_id="media-client",today=portalDateKey(),secret="project-portal-media-test";
  Deno.env.set("NEXTOS_PORTAL_PIN_KEY",secret);
  Deno.env.set("NEXTOS_GOOGLE_TOKEN_KEY",secret);
  Deno.env.set("NEXT_GOOGLE_CLIENT_ID","client-id");
  Deno.env.set("NEXT_GOOGLE_CLIENT_SECRET","client-secret");
  const encrypted=await encryptGoogleSecret("fake-drive-token",secret);
  const contract={id:"media-contract",empresa_id,cliente_id,tipo_valor:"total",status_contrato:"ativo",data_inicio:today};
  const project={id:"media-project",empresa_id,cliente_id,contrato_id:contract.id,nome_projeto:"Drone Capture",data_inicio:today,prazo:today,status:"em_andamento",driveFolderId:"media-root",driveMateriaisFolderId:"media-materials",driveEntregaveisFolderId:"media-finals"};
  const album={id:"media-album",empresa_id,cliente_id,projeto_id:project.id,nome_peca:"Galeria",tipo_de_peca:"foto",controle_entregavel:"lote",quantidade_total:15,quantidade_concluida:15,status_da_peca:"publicado",link_do_arquivo:"https://drive.google.com/drive/folders/media-album-folder"};
  const credential={id:"media-credential",empresa_id,cliente_id,pin_hash:await hashPortalPin("2468",cliente_id,secret),pin_updated_at:new Date().toISOString()};
  const e:any={Cliente:mem([{id:cliente_id,empresa_id,email:"media@test.invalid",nome:"Cliente de teste",status:"ativo",driveFolderId:"media-client-root"}]),Contrato:mem([contract]),Projeto:mem([project]),CicloMensal:mem(),CycleShare:mem(),ClientPortalCredential:mem([credential]),Empresa:mem([{id:empresa_id,nome:"Empresa",status:"ativa"}]),Catalogo:mem(),AppConfig:mem(),Tarefa:mem(),PecaConteudo:mem([album]),Agenda:mem(),Financeiro:mem(),RoteiroGeracao:mem(),ContratoDocumento:mem(),ContratoAceiteEletronico:mem(),EventoSistema:mem(),NotificacaoLeitura:mem(),
    GoogleConnection:mem([{id:"connection",empresa_id,status:"active",arquivado:false,drive_enabled:true,access_token_ciphertext:encrypted.ciphertext,access_token_iv:encrypted.iv,token_expires_at:"2099-01-01T00:00:00.000Z"}])};
  const folder=(id:string,name:string,parent:string)=>({id,name,mimeType:"application/vnd.google-apps.folder",parents:[parent],trashed:false});
  const rows:any[]=[folder("media-root","PROJETO - Drone Capture","media-client-root"),folder("media-finals","02_ENTREGAVEIS","media-root"),folder("media-materials","01_MATERIAIS","media-root"),folder("media-raw","BRUTOS","media-materials"),folder("media-h","Videos 16x9","media-raw"),folder("media-v","Videos 9x16","media-raw"),folder("media-private","SELECIONADOS","media-materials"),folder("media-album-folder","Imagens","media-finals"),
    {id:"media-take-h",name:"horizontal.mp4",mimeType:"video/mp4",parents:["media-h"]},{id:"media-take-v",name:"vertical.mov",mimeType:"video/quicktime",parents:["media-v"]},{id:"media-audio",name:"interno.ogg",mimeType:"audio/ogg",parents:["media-materials"]},
    {id:"media-img",name:"foto.jpg",mimeType:"image/jpeg",parents:["media-album-folder"],webViewLink:"https://drive.google.com/file/d/media-img/view"}];
  const permissions=new Set<string>();const writes:string[]=[];const permissionReads:string[]=[];
  const original=globalThis.fetch;
  globalThis.fetch=async(input:any,init?:RequestInit)=>{
    const url=new URL(String(input));if(url.hostname!=="www.googleapis.com")throw Error("External request prohibited in test");
    const parts=url.pathname.split("/");const id=parts[4];
    if(parts[5]==="permissions"){
      if(init?.method==="POST"){
        const payload=JSON.parse(String(init.body));eq(payload,{type:"anyone",role:"reader",allowFileDiscovery:false});
        writes.push(id);permissions.add(id);return Response.json({id:"anyone",type:"anyone",role:"reader",allowFileDiscovery:false});
      }
      permissionReads.push(id);
      return Response.json({permissions:permissions.has(id)?[{id:"anyone",type:"anyone",role:"reader",allowFileDiscovery:false}]:[]});
    }
    if(id)return Response.json(rows.find(x=>x.id===id)||null);
    const parent=(url.searchParams.get("q")||"").match(/'([^']+)' in parents/)?.[1];
    return Response.json({files:rows.filter(x=>x.parents.includes(parent))});
  };
  const invoke=async(data:any)=>{const res=await handleRequest(new Request("https://portal.test",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)}),()=>({auth:{me:async()=>null},asServiceRole:{entities:e}}));return {status:res.status,body:await res.json()};};
  try{
    const login=await invoke({operation:"portal_login",identifier:"media@test.invalid",pin:"2468"});
    eq(login.status,200);
    const auth={token:login.body.token,session:login.body.session,cycleId:"project:media-project"};
    eq((await invoke({operation:"public_view",...auth,session:"invalid"})).status,401);eq(writes,[]);
    const view=await invoke({operation:"public_view",...auth});
    eq(view.status,200);eq(view.body.cycle.deliverablesFolderUrl,"https://drive.google.com/drive/folders/media-finals");
    eq(view.body.cycle.rawMediaFolders,[{label:"Takes brutos · 16:9",url:"https://drive.google.com/drive/folders/media-h"},{label:"Takes brutos · 9:16",url:"https://drive.google.com/drive/folders/media-v"}]);
    eq(writes,["media-finals","media-h","media-v"]);
    eq(permissionReads,["media-finals","media-finals","media-h","media-h","media-v","media-v"]);
    eq(view.body.deliverables[0].finalUrl,album.link_do_arquivo);eq(view.body.deliverables[0].quantityTotal,15);eq(view.body.deliverables[0].quantityCompleted,15);
    const files=await invoke({operation:"public_files",...auth});
    eq(files.status,200);eq(files.body.files.map((f:any)=>f.id),["media-img"]);eq(writes,["media-finals","media-h","media-v"]);
    eq(album.status_da_peca,"publicado");
    eq((await invoke({operation:"public_view",...auth,cycleId:"project:other"})).status,404);
    eq(writes,["media-finals","media-h","media-v"]);
  }finally{globalThis.fetch=original;}
});
