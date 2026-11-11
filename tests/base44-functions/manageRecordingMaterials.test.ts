import { handleRequest } from "../../base44/functions/manageRecordingMaterials/handler.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
function assert(value: unknown, message = "Assertion failed"): asserts value { if (!value) throw new Error(message); }

function setup() {
  const user = { id: "user-1", email: "video@next.test", role: "user" };
  const profile = {
    id: "access-video", empresa_id: "empresa-a", user_id: user.id, email_normalizado: user.email,
    status: "ativo", papel: "producao", modulos_habilitados: ["tarefas", "pecas", "projetos", "ciclos"],
    empresa_plano: "business", empresa_is_plataforma: false,
  };
  const stores:any = {
    Tarefa: [
      { id:"recording-1", empresa_id:"empresa-a", ciclo_mensal_id:"cycle-1", cliente_id:"client-1", tipo:"gravacao", titulo:"Gravar materiais", status:"em_andamento", responsavel_id:"access-video", ordem:5, arquivado:false },
      { id:"editing-1", empresa_id:"empresa-a", ciclo_mensal_id:"cycle-1", cliente_id:"client-1", tipo:"edicao", titulo:"Editar materiais", status:"pendente", responsavel_id:"editor-1", responsaveis_ids:["editor-1"], ordem:6, arquivado:false },
    ],
    CicloMensal: [{ id:"cycle-1", empresa_id:"empresa-a", cliente_id:"client-1", driveProjetosFolderId:"selected-root", arquivado:false }],
    PecaConteudo: [
      { id:"piece-1", empresa_id:"empresa-a", ciclo_mensal_id:"cycle-1", cliente_id:"client-1", nome_peca:"Reel 01", tipo_de_peca:"reels", ordem_da_peca:1, status_da_peca:"producao", link_brutos:"", arquivado:false },
      { id:"piece-2", empresa_id:"empresa-a", ciclo_mensal_id:"cycle-1", cliente_id:"client-1", nome_peca:"Reel 02", tipo_de_peca:"reels", ordem_da_peca:2, status_da_peca:"producao", link_brutos:"", arquivado:false },
    ],
    EventoSistema: [],
  };
  const entity = (name:string) => ({
    get: async (id:string) => (stores[name]||[]).find((x:any)=>x.id===id)||null,
    filter: async (query:any, sort?:string, limit?:number) => (stores[name]||[]).filter((row:any)=>Object.entries(query||{}).every(([k,v])=>row[k]===v)).slice(0,limit||500),
    update: async (id:string, patch:any) => {
      const row=(stores[name]||[]).find((x:any)=>x.id===id);
      if (!row) throw new Error("not found");
      Object.assign(row,patch);
      return row;
    },
    create: async (data:any) => {
      const row={id:`${name.toLowerCase()}-${(stores[name]||[]).length+1}`,...data};
      stores[name] ||= [];
      stores[name].push(row);
      return row;
    },
  });
  const entities:any = {
    Empresa: { get: async () => ({ id:"empresa-a", status:"ativa", plano:"business", is_plataforma:false, arquivado:false }), filter:async()=>[{ id:"empresa-a", status:"ativa", plano:"business" }] },
    UsuarioAcesso: { get:async()=>profile, filter:async()=>[profile] },
    Tarefa: entity("Tarefa"),
    CicloMensal: entity("CicloMensal"),
    PecaConteudo: entity("PecaConteudo"),
    EventoSistema: entity("EventoSistema"),
  };
  const driveFiles = [
    { id:"folder-1", name:"Gravação 1", mimeType:"application/vnd.google-apps.folder", webViewLink:"https://drive.google.com/drive/folders/folder-1", appProperties:{ nextos_recording_index:"1", nextos_cycle_id:"cycle-1", nextos_client_id:"client-1" } },
    { id:"folder-2", name:"Gravação 2", mimeType:"application/vnd.google-apps.folder", webViewLink:"https://drive.google.com/drive/folders/folder-2", appProperties:{ nextos_recording_index:"2", nextos_cycle_id:"cycle-1", nextos_client_id:"client-1" } },
  ];
  const fetchImpl = async (url:any) => {
    const value=String(url);
    if (value.includes("selected-root") && value.includes("files%28id")) return Response.json({ files: driveFiles });
    if (value.includes("folder-1")) return Response.json({ files:[{id:"video-1",name:"take.mp4",mimeType:"video/mp4"}] });
    if (value.includes("folder-2")) return Response.json({ files:[] });
    return Response.json({ files:[] });
  };
  const deps:any = {
    createClient: () => ({ auth:{ me:async()=>user }, asServiceRole:{ entities }, cleanup:()=>{} }),
    getGoogleAccess: async () => ({ accessToken:"token" }),
    fetchImpl,
    now: () => new Date("2026-11-11T13:30:00.000Z"),
  };
  return { stores, deps };
}

Deno.test("lista pastas de gravacao sem iniciar edicao", async () => {
  const s=setup();
  const response=await handleRequest(new Request("https://next.test/manageRecordingMaterials",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operation:"list",recordingTaskId:"recording-1"})}),s.deps);
  equal(response.status,200);
  const body=await response.json();
  equal(body.folders.map((x:any)=>x.label),["Gravação 1","Gravação 2"]);
  equal(s.stores.Tarefa.find((x:any)=>x.id==="editing-1").status,"pendente");
});

Deno.test("liberar primeira pasta inicia edicao e cria evento idempotente", async () => {
  const s=setup();
  const request=()=>new Request("https://next.test/manageRecordingMaterials",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operation:"release",recordingTaskId:"recording-1",folderId:"folder-1"})});
  const first=await handleRequest(request(),s.deps);
  equal(first.status,200);
  const body=await first.json();
  equal(body.editingTask.status,"em_andamento");
  equal(body.released,true);
  equal(s.stores.EventoSistema.length,1);
  const after=JSON.parse(s.stores.EventoSistema[0].dados_posteriores);
  equal(after.material_label,"Gravação 1");
  equal(after.editing_task_id,"editing-1");
  equal(after.peca_conteudo_id,"piece-1");
  equal(s.stores.PecaConteudo[0].link_brutos,"https://drive.google.com/drive/folders/folder-1");

  const second=await handleRequest(request(),s.deps);
  equal(second.status,200);
  equal(s.stores.EventoSistema.length,1);
});

Deno.test("nao libera pasta vazia", async () => {
  const s=setup();
  const response=await handleRequest(new Request("https://next.test/manageRecordingMaterials",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operation:"release",recordingTaskId:"recording-1",folderId:"folder-2"})}),s.deps);
  equal(response.status,409);
  const body=await response.json();
  equal(body.code,"RECORDING_FOLDER_EMPTY");
  assert(s.stores.Tarefa.find((x:any)=>x.id==="editing-1").status==="pendente");
});
