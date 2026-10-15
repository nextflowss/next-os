import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { handleRequest as savePdf } from "../saveRoteiroPdfToDrive/handler.ts";
import { handleRequest as ensureFolders } from "../createClientDriveFolder/handler.ts";

const text = (v: unknown, limit = 300) => String(v ?? "").trim().slice(0,limit);
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve,ms));
function asUser(base44: any, job: any) {
  const user = { id:job.owner_user_id, email:job.owner_email };
  return new Proxy(base44,{
    get(target,property) {
      if (property === "auth") return { me: async () => user };
      if (property === "cleanup") return () => {};
      return Reflect.get(target,property);
    },
  });
}
async function validatePdfUrl(source: string, fetchImpl: typeof fetch) {
  const url = new URL(source);
  const host = url.hostname.toLowerCase();
  const domains = ["base44.app","base44.com","base44.ai","amazonaws.com","cloudfront.net","storage.googleapis.com","r2.dev"];
  if (url.protocol !== "https:" || !domains.some(domain => host === domain || host.endsWith("." + domain))) {
    throw new Error("Origem temporária do PDF não permitida.");
  }
  const response = await fetchImpl(url.toString(),{redirect:"error"});
  if (!response.ok) throw new Error("Não foi possível recuperar o PDF temporário.");
  const blob = await response.blob();
  if (!blob.size || blob.size > 20 * 1024 * 1024 || await blob.slice(0,5).text() !== "%PDF-") {
    throw new Error("O PDF temporário está vazio, corrompido ou excede o limite.");
  }
  return blob;
}
async function invokePdfHandler(base44: any, job: any, role: "cliente"|"producao", fetchImpl: typeof fetch) {
  const blob = await validatePdfUrl(role === "cliente" ? job.pdf_cliente_source_url : job.pdf_producao_source_url,fetchImpl);
  const pdf = new File([blob], `Roteiros-${role}-${text(job.nome_cliente,80)}.pdf`,{type:"application/pdf"});
  const form = new FormData();
  form.set("pdf",pdf);form.set("clienteId",job.cliente_id);
  form.set("cicloId",job.ciclo_mensal_id);form.set("conversaId",job.conversa_id);
  form.set("generationId",job.geracao_id);form.set("fileRole",role);
  form.set("fileName",pdf.name);
  const response = await savePdf(new Request("https://nextos.internal/savePdf",{method:"POST",body:form}),{
    createClient:()=>asUser(base44,job),fetch:fetchImpl,
  });
  const result = await response.json().catch(()=>({}));
  if (!response.ok || !result?.fileId || !result?.webViewLink) {
    throw new Error(text(result?.error || `Não foi possível salvar PDF ${role} no Drive.`,450));
  }
  return result;
}
function canEditPiece(piece: any, conversaId: string) {
  if (piece.arquivado === true || piece.publicado === true || ["aprovado","publicado","cancelado","aguardando_aprovacao"].includes(text(piece.status_da_peca))) return false;
  if (piece.link_do_arquivo) return false;
  const linked = text(piece.roteiro_conversa_id);
  if (linked && linked !== conversaId) return false;
  if (!linked && (piece.roteiros_ia || piece.roteiro_drive_url || piece.status_roteiro === "gerado")) return false;
  return ["reels","video_curto","storytelling","video_institucional","criativo_campanha","stories"].includes(text(piece.tipo_de_peca).toLowerCase());
}
function pieceNumber(piece:any) { const m = text(piece.nome_peca,200).match(/\b(?:reel|v[íi]deo|video|story(?:telling)?)\s*0*(\d+)\b/i); return m ? Number(m[1]) : 0; }
async function syncPieces(base44:any,job:any,productionUrl:string,productionFileId:string) {
  const entities = base44.asServiceRole.entities;
  const videos = JSON.parse(job.roteiros_json);
  const data = await entities.PecaConteudo.filter({ciclo_mensal_id:job.ciclo_mensal_id,empresa_id:job.empresa_id},"ordem_da_peca",150);
  const candidates = (Array.isArray(data)?data:[]).filter((p:any)=>canEditPiece(p,job.conversa_id));
  const byNumber = new Map<number,any>();
  candidates.forEach((p:any)=>{const num=pieceNumber(p);if(num>0 && !byNumber.has(num))byNumber.set(num,p);});
  const used = new Set<string>();
  for (let i=0;i<videos.length;i++){
    const video = videos[i];
    const number = Math.max(1,Number(video?.num || video?.numero || i+1));
    let p = byNumber.get(number);
    if (!p || used.has(p.id)) p = candidates[number-1];
    if (!p || used.has(p.id)) p = candidates.find((item:any)=>!used.has(item.id));
    if (!p || used.has(p.id)) continue;
    used.add(p.id);
    const patch:any = {
      roteiro_conversa_id:job.conversa_id,status_roteiro:"gerado",
      roteiro_drive_file_id:productionFileId,roteiro_drive_url:productionUrl,
      roteiro_drive_saved_at:new Date().toISOString(),
    };
    const title = text(video?.titulo || video?.tema_titulo || video?.tema,400);
    const caption = text(video?.legenda || video?.legenda_pronta || video?.caption,8000);
    if (title && !text(p.tema_titulo)) patch.tema_titulo=title;
    if (caption && !text(p.legenda_pronta)) patch.legenda_pronta=caption;
    if (!text(p.roteiros_ia)) patch.roteiros_ia=JSON.stringify({status:"roteiros_gerados",ideias:[video]});
    await entities.PecaConteudo.update(p.id,patch);
  }
}
async function workOne(base44:any,job:any,fetchImpl:typeof fetch) {
  const entities=base44.asServiceRole.entities;
  const jobs=entities.RoteiroPublicacaoJob;
  const stamp=()=>new Date().toISOString();
  const stage=async (value:string,extra:any={})=>jobs.update(job.id,{etapa:value,atualizado_em:stamp(),...extra});
  try {
    await stage("Validando vínculo e pastas de roteiro",{
      status:"processing",erro:"",tentativas:Number(job.tentativas||0)+1,iniciado_em:job.iniciado_em || stamp(),
    });
    const [cycle,conversation,generation]=await Promise.all([
      entities.CicloMensal.get(job.ciclo_mensal_id),entities.ConversaIA.get(job.conversa_id),entities.RoteiroGeracao.get(job.geracao_id),
    ]);
    if ([cycle,conversation,generation].some((r:any)=>text(r?.empresa_id)!==job.empresa_id)
      || cycle.cliente_id!==job.cliente_id || conversation.cliente_id!==job.cliente_id
      || conversation.ciclo_mensal_id!==job.ciclo_mensal_id || generation.conversa_id!==job.conversa_id) {
      throw new Error("O vínculo do roteiro mudou. Publicação interrompida por segurança.");
    }
    // Nunca reverificar toda a árvore de pastas. Reparar somente se faltar
    // o par de pastas usado pelo salvamento do roteiro.
    if (!cycle.driveFolderId || !cycle.driveRoteirosFolderId) {
      await stage("Criando as pastas ausentes do ciclo");
      const body=JSON.stringify({clienteId:job.cliente_id,cicloId:job.ciclo_mensal_id});
      const result=await ensureFolders(new Request("https://nextos.internal/ensure",{method:"POST",headers:{"Content-Type":"application/json"},body}),{
        createClient:()=>asUser(base44,job),fetch:fetchImpl,
      });
      if(!result.ok){const data=await result.json().catch(()=>({}));throw new Error(text(data?.error || "Não foi possível criar as pastas do ciclo.",450));}
    }
    let clientId=text(job.pdf_cliente_drive_file_id||generation.drive_cliente_pdf_file_id);
    let clientUrl=text(job.pdf_cliente_drive_url||generation.drive_cliente_pdf_url,5000);
    let productionId=text(job.pdf_producao_drive_file_id||generation.drive_producao_pdf_file_id);
    let productionUrl=text(job.pdf_producao_drive_url||generation.drive_producao_pdf_url,5000);
    if (!clientUrl || !clientId) {
      await stage("Salvando PDF Cliente no Drive");
      const result=await invokePdfHandler(base44,job,"cliente",fetchImpl);
      clientId=result.fileId;clientUrl=result.webViewLink;
      await stage("PDF Cliente salvo",{pdf_cliente_drive_file_id:clientId,pdf_cliente_drive_url:clientUrl});
    }
    if (!productionUrl || !productionId) {
      await stage("Salvando PDF Produção no Drive");
      const result=await invokePdfHandler(base44,job,"producao",fetchImpl);
      productionId=result.fileId;productionUrl=result.webViewLink;
      await stage("PDF Produção salvo",{pdf_producao_drive_file_id:productionId,pdf_producao_drive_url:productionUrl});
    }
    await stage("Vinculando roteiros aos entregáveis");
    await syncPieces(base44,job,productionUrl,productionId);
    await stage("Confirmando pacote para o Portal");
    await entities.ConversaIA.update(job.conversa_id,{
      possui_roteiros:true,quantidade_roteiros:JSON.parse(job.roteiros_json).length,
      ultima_mensagem:"Pacote final aprovado e publicado no Drive.",
      data_ultima_interacao:stamp(),
    });
    // A marca da aprovação só aparece depois da confirmação dos DOIS PDFs.
    // Reuso dos arquivos e busca pelo mesmo marcador tornam a retomada idempotente.
    const messages=await entities.MensagemIA.filter({conversa_id:job.conversa_id,empresa_id:job.empresa_id},"-created_date",100);
    const rows=Array.isArray(messages)?messages:[];
    if(!rows.some((message:any)=>message.role==="system" && message.conteudo===job.marcador_aprovacao)){
      await entities.MensagemIA.create({
        empresa_id:job.empresa_id,conversa_id:job.conversa_id,role:"system",
        conteudo:job.marcador_aprovacao,tipo_conteudo:"texto",
        ordem:Math.max(0,...rows.map((row:any)=>Number(row.ordem)||0))+1,
        nextos_owner_user_id:job.owner_user_id,nextos_owner_email:job.owner_email,
      });
    }
    await stage("Publicação concluída",{status:"completed",concluido_em:stamp(),erro:"",
      pdf_cliente_drive_url:clientUrl,pdf_producao_drive_url:productionUrl,
      pdf_cliente_drive_file_id:clientId,pdf_producao_drive_file_id:productionId});
  }catch(error){
    console.error("[processRoteiroPublication]",{job:job.id,code:"PUBLICATION_FAILED",step:job.etapa,message:text((error as Error)?.message,220)});
    await stage("Publicação pendente de retomada",{status:"failed",
      erro:text((error as Error)?.message || "Não foi possível concluir a publicação.",500)});
  }
}
export async function handleRequest(request:Request,deps:{createClient?:(r:Request)=>any,fetch?:typeof fetch}={}) {
  const base44=(deps.createClient||createClientFromRequest)(request);
  try {
    const entities=base44.asServiceRole.entities;
    if(!entities?.RoteiroPublicacaoJob) return Response.json({ok:false,error:"Fila não configurada."},{status:503});
    const pending=await entities.RoteiroPublicacaoJob.filter({status:"pending"},"created_date",12);
    const stale=await entities.RoteiroPublicacaoJob.filter({status:"processing"},"updated_date",12);
    const now=Date.now();
    const retry=(Array.isArray(stale)?stale:[]).filter((j:any)=>Date.parse(j.atualizado_em||j.iniciado_em||"") < now-4*60_000 && Number(j.tentativas||0)<4);
    const jobs=[...(Array.isArray(pending)?pending:[]),...retry].slice(0,4);
    for(const job of jobs) await workOne(base44,job,deps.fetch||fetch);
    return Response.json({ok:true,processed:jobs.length});
  }catch(error) {
    console.error("[processRoteiroPublication]",{code:"PROCESS_FAILED",message:text((error as Error)?.message,160)});
    return Response.json({ok:false,error:"O processamento será retomado pelo próximo ciclo."},{status:503});
  }finally{base44.cleanup?.();}
}
export default handleRequest;
