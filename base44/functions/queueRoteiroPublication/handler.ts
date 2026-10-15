import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "../../shared/nextos-access.ts";

const clean = (value: unknown, limit = 300) => String(value ?? "").trim().slice(0, limit);
function storageUrl(value: unknown) {
  const input = clean(value, 2048);
  try {
    const url = new URL(input);
    const hostname = url.hostname.toLowerCase();
    const domains = ["base44.app","base44.com","base44.ai","amazonaws.com","cloudfront.net","storage.googleapis.com","r2.dev"];
    return url.protocol === "https:" && domains.some(domain => hostname === domain || hostname.endsWith("." + domain)) ? url.toString() : "";
  } catch { return ""; }
}

export async function handleRequest(request: Request, createClient = createClientFromRequest): Promise<Response> {
  const base44 = createClient(request);
  try {
    const user = await base44.auth.me();
    if (!user) return Response.json({error:"Entre novamente.",code:"UNAUTHORIZED"}, {status:401});
    const payload = await request.json().catch(() => ({}));
    const access = await resolveAccessProfile(user, base44.asServiceRole.entities, {allowBootstrap:true,touchLastAccess:false});
    const profile = access.rawProfile;
    if (!access.allowed || !profile || !canPerform(profile,"use_ai","PecaConteudo")) {
      return Response.json({error:"Acesso negado.",code:"FORBIDDEN"}, {status:403});
    }
    const company = clean(profile.empresa_id,120);
    const jobs = base44.asServiceRole.entities.RoteiroPublicacaoJob;
    if (payload?.action === "status") {
      const record = await jobs.get(clean(payload.jobId,200)).catch(() => null);
      if (!record || clean(record.empresa_id) !== company || clean(record.owner_user_id) !== clean(user.id)) {
        return Response.json({error:"Publicação não encontrada.",code:"JOB_NOT_FOUND"}, {status:404});
      }
      return Response.json({ok:true,jobId:record.id,status:record.status,stage:record.etapa || "",
        error:record.status === "failed" ? clean(record.erro,700) : "",
        clientUrl:record.status === "completed" ? record.pdf_cliente_drive_url || "" : "",
        productionUrl:record.status === "completed" ? record.pdf_producao_drive_url || "" : ""});
    }
    if (payload?.action !== "enqueue") return Response.json({error:"Ação inválida."},{status:400});
    const clienteId = clean(payload.clienteId,120);
    const cicloId = clean(payload.cicloId,120);
    const conversaId = clean(payload.conversaId,120);
    const geracaoId = clean(payload.geracaoId,120);
    const jobKey = clean(payload.jobKey,100);
    const clientSource = storageUrl(payload.clientSource);
    const productionSource = storageUrl(payload.productionSource);
    const videos = Array.isArray(payload.videos) ? payload.videos : [];
    const marker = clean(payload.marker,100000);
    const snapshot = JSON.stringify(videos);
    if (![clienteId,cicloId,conversaId,geracaoId,clientSource,productionSource].every(Boolean)
      || !/^[a-f0-9]{64}$/i.test(jobKey) || videos.length < 1 || videos.length > 100
      || snapshot.length > 180000 || !marker.startsWith("__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:")) {
      return Response.json({error:"Dados insuficientes para registrar a publicação.",code:"INVALID_PUBLICATION"}, {status:400});
    }
    const entities = base44.asServiceRole.entities;
    const [cliente,ciclo,conversa,geracao] = await Promise.all([
      entities.Cliente.get(clienteId),entities.CicloMensal.get(cicloId),
      entities.ConversaIA.get(conversaId),entities.RoteiroGeracao.get(geracaoId),
    ]);
    if ([cliente,ciclo,conversa,geracao].some(row => clean(row?.empresa_id) !== company)
      || ciclo.cliente_id !== clienteId || conversa.cliente_id !== clienteId
      || conversa.ciclo_mensal_id !== cicloId || clean(conversa.peca_conteudo_id)
      || geracao.conversa_id !== conversaId || (geracao.ciclo_mensal_id && geracao.ciclo_mensal_id !== cicloId)
      || (geracao.cliente_id && geracao.cliente_id !== clienteId)) {
      return Response.json({error:"Cliente, ciclo, conversa e geração não correspondem.",code:"CONTEXT_MISMATCH"},{status:409});
    }
    const duplicates = await jobs.filter({empresa_id:company,job_key:jobKey},"-created_date",5);
    const previous = Array.isArray(duplicates) ? duplicates[0] : null;
    if (previous) {
      if (previous.status === "failed") {
        await jobs.update(previous.id,{status:"pending",etapa:"Retomando publicação",erro:"",atualizado_em:new Date().toISOString()});
      }
      return Response.json({ok:true,queued:true,jobId:previous.id,status:previous.status === "failed" ? "pending" : previous.status});
    }
    const job = await jobs.create({
      empresa_id:company,job_key:jobKey,cliente_id:clienteId,ciclo_mensal_id:cicloId,
      conversa_id:conversaId,geracao_id:geracaoId,owner_user_id:clean(user.id,200),
      owner_email:clean(user.email,300),pdf_cliente_source_url:clientSource,
      pdf_producao_source_url:productionSource,roteiros_json:snapshot,
      marcador_aprovacao:marker,nome_cliente:clean(payload.clientName,200),
      status:"pending",etapa:"Na fila para publicação",tentativas:0,atualizado_em:new Date().toISOString(),
    });
    return Response.json({ok:true,queued:true,jobId:job.id,status:"pending"});
  } catch (caught) {
    console.error("[queueRoteiroPublication]",{code:"QUEUE_FAILURE",message:clean((caught as Error)?.message,160)});
    return Response.json({error:"Não foi possível registrar a publicação. Tente novamente.",code:"QUEUE_FAILURE"},{status:503});
  } finally { base44.cleanup?.(); }
}
export default handleRequest;
