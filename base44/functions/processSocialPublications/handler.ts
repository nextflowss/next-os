import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { planHasCapability } from "../../shared/nextos-access.ts";
import {
  SocialPublishingError,
  decryptSecretWithFallback,
  encryptSecret,
  legacySocialSecret,
  publishFacebook,
  publishInstagram,
  safeText,
  socialSecret,
} from "../../shared/social-publishing.ts";

function sanitizeError(error: unknown) {
  return safeText(error instanceof Error ? error.message : "Falha na publicação social.", 500);
}

async function appendPublishedEvent(entities: any, publication: any, now: Date) {
  await entities.EventoSistema.create({
    empresa_id: safeText(publication.empresa_id, 120),
    entidade: "SocialPublication",
    registro_id: safeText(publication.id, 120),
    acao: "update",
    dados_anteriores: JSON.stringify({ status: publication.status }),
    dados_posteriores: JSON.stringify({ status: "published", networks: publication.networks, publishedAt: now.toISOString() }),
    usuario_id: "automacao:publicacao-social",
    origem: "automacao",
    comando: "social_publication_published",
    correlation_id: crypto.randomUUID(),
    causation_id: safeText(publication.peca_conteudo_id, 120),
    status_processamento: "processado",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: now.toISOString(),
  }).catch(() => undefined);
}

async function publicationTaskForPiece(entities: any, publication: any) {
  const empresaId = safeText(publication?.empresa_id, 120);
  const pieceId = safeText(publication?.peca_conteudo_id, 120);
  if (!empresaId || !pieceId) return null;
  const rows = await entities.Tarefa.filter({ empresa_id: empresaId, peca_conteudo_id: pieceId, tipo: "publicacao" }, "ordem", 50).catch(() => []);
  return (Array.isArray(rows) ? rows : []).find((row: any) => row.arquivado !== true && row.status !== "cancelada") || null;
}

async function completePublicationTask(base44: any, entities: any, publication: any, now: Date) {
  const task = await publicationTaskForPiece(entities, publication);
  if (!task) return null;
  const realDate = now.toISOString().slice(0, 10);
  if (task.status !== "concluida" || task.concluida !== true || String(task.data_conclusao || "") !== realDate) {
    const completedTask = await entities.Tarefa.update(task.id, { status: "concluida", concluida: true, data_conclusao: realDate }).catch(() => null);
    if (!completedTask) return null;
    await entities.EventoSistema.create({
      empresa_id: safeText(publication.empresa_id, 120),
      entidade: "Tarefa",
      registro_id: safeText(task.id, 120),
      acao: "update",
      dados_anteriores: JSON.stringify({ status: task.status, concluida: task.concluida === true, data_conclusao: task.data_conclusao || "" }),
      dados_posteriores: JSON.stringify({ status: "concluida", concluida: true, data_conclusao: realDate, origem: "publicacao_social" }),
      usuario_id: "automacao:publicacao-social",
      origem: "automacao",
      comando: "social_publication_completed_task",
      correlation_id: crypto.randomUUID(),
      causation_id: safeText(publication.id, 120),
      status_processamento: "processado",
      processado_pelo_agente: false,
      erro_processamento: "",
      data_evento: now.toISOString(),
    }).catch(() => undefined);
  }
  await base44.functions.invoke("syncProductionState", {
    operation: "recalculate_from_task",
    taskId: task.id,
    reason: "social_publication_completed",
  }).catch(() => undefined);
  return task;
}

async function processOne(base44: any, entities: any, publication: any, fetchImpl: typeof fetch, primarySecret: string, legacySecret: string, now: Date) {
  const empresaId = safeText(publication.empresa_id, 120);
  const company = await entities.Empresa.get(empresaId).catch(() => null);
  if (!company || company.arquivado === true || company.status !== "ativa" || !planHasCapability(company.plano, "social")) {
    await entities.SocialPublication.update(publication.id, {
      status: "scheduled",
      last_attempt_at: now.toISOString(),
      last_error: "O plano atual não inclui publicação integrada em redes sociais.",
    }).catch(() => undefined);
    return { id: publication.id, status: "plan_not_available" };
  }
  const channel = await entities.SocialChannel.get(safeText(publication.social_channel_id, 120)).catch(() => null);
  if (!channel || channel.arquivado === true || channel.status !== "active" || safeText(channel.empresa_id, 120) !== empresaId) {
    await entities.SocialPublication.update(publication.id, {
      status: "error",
      last_attempt_at: now.toISOString(),
      attempt_count: Number(publication.attempt_count || 0) + 1,
      last_error: "O canal social foi desconectado ou não está mais disponível.",
    });
    return { id: publication.id, status: "error" };
  }

  let pageToken = "";
  try {
    const decrypted = await decryptSecretWithFallback(
      safeText(channel.credential_ciphertext, 5000),
      safeText(channel.credential_iv, 500),
      [primarySecret, legacySecret],
    );
    pageToken = decrypted.value;
    if (primarySecret && (decrypted.keyIndex > 0 || safeText(channel.credential_key_version, 40) !== "social_v1")) {
      const migrated = await encryptSecret(pageToken, primarySecret);
      await entities.SocialChannel.update(channel.id, {
        credential_ciphertext: migrated.ciphertext,
        credential_iv: migrated.iv,
        credential_key_version: "social_v1",
      }).catch(() => undefined);
    }
  } catch (error) {
    await entities.SocialPublication.update(publication.id, {
      status: "error",
      last_attempt_at: now.toISOString(),
      attempt_count: Number(publication.attempt_count || 0) + 1,
      last_error: sanitizeError(error),
    });
    return { id: publication.id, status: "error" };
  }

  const requested = new Set(Array.isArray(publication.networks) ? publication.networks.map(String) : []);
  let facebookPostId = safeText(publication.facebook_post_id, 300);
  let instagramCreationId = safeText(publication.instagram_creation_id, 300);
  let instagramMediaId = safeText(publication.instagram_media_id, 300);
  const errors: string[] = [];
  let instagramProcessing = false;

  if (requested.has("facebook") && !facebookPostId) {
    try {
      facebookPostId = await publishFacebook(fetchImpl, channel, publication, pageToken);
      await entities.SocialPublication.update(publication.id, { facebook_post_id: facebookPostId, last_error: "" });
    } catch (error) {
      errors.push(`Facebook: ${sanitizeError(error)}`);
    }
  }

  if (requested.has("instagram") && !instagramMediaId) {
    try {
      const instagram = await publishInstagram(fetchImpl, channel, { ...publication, instagram_creation_id: instagramCreationId }, pageToken);
      instagramCreationId = instagram.creationId || instagramCreationId;
      instagramMediaId = instagram.mediaId || instagramMediaId;
      instagramProcessing = instagram.status === "processing";
      await entities.SocialPublication.update(publication.id, {
        instagram_creation_id: instagramCreationId,
        instagram_media_id: instagramMediaId,
        status: instagramProcessing ? "processing" : publication.status,
        last_error: "",
      });
    } catch (error) {
      errors.push(`Instagram: ${sanitizeError(error)}`);
    }
  }

  const facebookDone = !requested.has("facebook") || Boolean(facebookPostId);
  const instagramDone = !requested.has("instagram") || Boolean(instagramMediaId);
  const attempts = Number(publication.attempt_count || 0) + 1;
  const basePatch = { attempt_count: attempts, last_attempt_at: now.toISOString() };

  if (facebookDone && instagramDone) {
    await entities.SocialPublication.update(publication.id, {
      ...basePatch,
      status: "published",
      facebook_post_id: facebookPostId,
      instagram_creation_id: instagramCreationId,
      instagram_media_id: instagramMediaId,
      published_at: now.toISOString(),
      last_error: "",
    });
    const realDate = now.toISOString().slice(0, 10);
    await entities.PecaConteudo.update(publication.peca_conteudo_id, {
      status_da_peca: "publicado",
      publicado: true,
      data_publicacao_real: realDate,
      status_source: "automatico",
      status_override_ativo: false,
    }).catch(() => undefined);
    const publicationTask = await completePublicationTask(base44, entities, publication, now);
    if (publication.agenda_id) {
      await entities.Agenda.update(publication.agenda_id, {
        status: "realizado",
        ...(publicationTask?.id ? { tarefa_id: safeText(publicationTask.id, 120) } : {}),
        ...(publicationTask?.responsavel_id ? { responsavel_id: safeText(publicationTask.responsavel_id, 120) } : {}),
      }).catch(() => undefined);
      await base44.functions.invoke("syncGoogleAgenda", { agendaId: publication.agenda_id }).catch(() => undefined);
    }
    await appendPublishedEvent(entities, publication, now);
    return { id: publication.id, status: "published" };
  }

  if (errors.length) {
    const partial = (requested.has("facebook") && Boolean(facebookPostId)) || (requested.has("instagram") && Boolean(instagramMediaId));
    await entities.SocialPublication.update(publication.id, {
      ...basePatch,
      status: partial ? "partial" : "error",
      facebook_post_id: facebookPostId,
      instagram_creation_id: instagramCreationId,
      instagram_media_id: instagramMediaId,
      last_error: errors.join(" · ").slice(0, 500),
    });
    return { id: publication.id, status: partial ? "partial" : "error" };
  }

  await entities.SocialPublication.update(publication.id, {
    ...basePatch,
    status: instagramProcessing ? "processing" : "scheduled",
    facebook_post_id: facebookPostId,
    instagram_creation_id: instagramCreationId,
    instagram_media_id: instagramMediaId,
    last_error: "",
  });
  return { id: publication.id, status: instagramProcessing ? "processing" : "scheduled" };
}

export async function handleRequest(
  request: Request,
  deps: { fetchImpl?: typeof fetch; envGet?: (name: string) => string | undefined; now?: () => Date } = {},
) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user || String(user.role || "").toLowerCase() !== "admin") {
      return Response.json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
    }
    const body = await request.json().catch(() => ({}));
    if (body?.mode !== "scheduled_social_publications" && body?.mode !== "manual_social_publications") {
      return Response.json({ error: "Invalid processing mode.", code: "INVALID_MODE" }, { status: 400 });
    }
    const envGet = deps.envGet || Deno.env.get;
    const secret = socialSecret(envGet);
    const legacySecret = legacySocialSecret(envGet);
    if (!secret && !legacySecret) return Response.json({ error: "Social token encryption is not configured.", code: "SOCIAL_ENCRYPTION_NOT_CONFIGURED" }, { status: 503 });
    const entities = base44.asServiceRole.entities;
    const now = deps.now?.() || new Date();
    const [scheduledRows, processingRows] = await Promise.all([
      entities.SocialPublication.filter({ status: "scheduled" }, "scheduled_at", 500).catch(() => []),
      entities.SocialPublication.filter({ status: "processing" }, "scheduled_at", 500).catch(() => []),
    ]);
    const byId = new Map<string, any>();
    for (const row of [...(Array.isArray(scheduledRows) ? scheduledRows : []), ...(Array.isArray(processingRows) ? processingRows : [])]) {
      if (row?.id) byId.set(String(row.id), row);
    }
    const due = [...byId.values()]
      .filter((row) => {
        const scheduledAt = Date.parse(String(row.scheduled_at || ""));
        return Number.isFinite(scheduledAt) && scheduledAt <= now.getTime() && Number(row.attempt_count || 0) < 20;
      })
      .slice(0, 100);
    const results = [];
    for (const publication of due) {
      try {
        results.push(await processOne(base44, entities, publication, deps.fetchImpl || fetch, secret, legacySecret, now));
      } catch (error) {
        const message = sanitizeError(error);
        await entities.SocialPublication.update(publication.id, {
          status: "error",
          attempt_count: Number(publication.attempt_count || 0) + 1,
          last_attempt_at: now.toISOString(),
          last_error: message,
        }).catch(() => undefined);
        results.push({ id: publication.id, status: "error" });
      }
    }
    return Response.json({ ok: true, checked: byId.size, due: due.length, results, at: now.toISOString() });
  } catch (caught) {
    const error = caught instanceof SocialPublishingError ? caught : new SocialPublishingError(500, "Social publication processing failed.", "SOCIAL_WORKER_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
