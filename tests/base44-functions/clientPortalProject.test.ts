import { handleRequest } from "../../base44/functions/cycleShare/handler.ts";
import { hashPortalPin } from "../../base44/shared/client-portal-security.ts";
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
