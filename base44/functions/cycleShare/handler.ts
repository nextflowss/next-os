import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { suggestedContractSigner } from "../../shared/client-representative.ts";
import { resolveProjectPortalFolders } from "../../shared/project-portal-media.ts";
import { resolveAccessProfile, canAccessModule } from "../../shared/nextos-access.ts";
import { getCompanyGoogleAccess, googleText } from "../../shared/google-workspace.ts";
import { generatePortalPin, hashPortalPin, issuePortalLoginHandle, issuePortalSession, portalPinSecret, validPortalPin, verifyPortalLoginHandle, verifyPortalPin, verifyPortalSession } from "../../shared/client-portal-security.ts";
import { ensureCycleDeliverablesOnServer, isRecordingHandoffTask } from "../../shared/recording-deliverables.ts";
import { syncSelectiveApprovedRoteiros } from "../../shared/selective-script-sync.ts";
import { nextOSPublicOrigin, sendPortalAccessOnce } from "../../shared/whatsapp-notification-delivery.ts";
import { contractPeriodAtIndex } from "../../shared/contract-period.ts";
import { eligiblePortalTarget, portalDateKey, portalScopeRecord, portalScopeReference, portalShareAnchor, rawPortalTarget, samePortalOwner } from "../../shared/client-portal-scope.ts";

function safeText(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function formatDateShort(value: unknown) {
  const date = safeText(value, 20).slice(0, 10);
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}` : date;
}

function portalNotificationFinanceStage(due: string, now: Date) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(now);
  const dueAt = new Date(`${due}T12:00:00-03:00`);
  const todayAt = new Date(`${today}T12:00:00-03:00`);
  if (Number.isNaN(dueAt.getTime()) || Number.isNaN(todayAt.getTime())) return null;
  const daysLate = Math.round((todayAt.getTime() - dueAt.getTime()) / 86400000);
  if (daysLate <= 0) return null;
  let stageDay = 1;
  if (daysLate >= 30) stageDay = 30 + Math.floor((daysLate - 30) / 15) * 15;
  else if (daysLate >= 20) stageDay = 20;
  else if (daysLate >= 10) stageDay = 10;
  else if (daysLate >= 5) stageDay = 5;
  return {
    key: `late${stageDay}`,
    title: stageDay === 1 ? "Cobrança em atraso" : "Lembrete de pagamento",
    daysLate,
  };
}

function portalNotificationRecordingStage(item: any, now: Date) {
  if (safeText(item?.tipo, 80) !== "gravacao") return null;
  const date = safeText(item?.data, 20);
  const time = safeText(item?.hora_inicio, 20);
  if (!date || !time) return null;
  const target = new Date(`${date}T${time}:00-03:00`);
  if (Number.isNaN(target.getTime())) return null;
  const diff = target.getTime() - now.getTime();
  const knownAt = new Date(String(item.updated_date || item.created_date || ""));
  const lead = Number.isNaN(knownAt.getTime()) ? Number.POSITIVE_INFINITY : target.getTime() - knownAt.getTime();
  if (diff <= 0) return null;
  if (diff <= 2 * 60 * 60 * 1000 && lead >= 3 * 60 * 60 * 1000) return { key: "two_hours", title: "Gravação em 2 horas", priority: "alta" };
  return null;
}

const SCRIPTABLE_PIECE_TYPES = new Set([
  "reels", "video_curto", "storytelling", "criativo_campanha",
  "video_institucional", "stories",
]);

function positiveInteger(value: unknown) {
  const number = Math.floor(Number(value) || 0);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function roteiroTaskTarget(task: any) {
  const title = safeText(task?.titulo, 240);
  const match = title.match(/\b(\d{1,2})\s*(?:v[ií]deos?|reels|roteiros?|stories)\b/i);
  return Math.min(50, positiveInteger(match?.[1]));
}

function expectedRoteiroQuantity(task: any, pieces: any[]) {
  const pieceTarget = (Array.isArray(pieces) ? pieces : []).filter((piece: any) =>
    piece?.arquivado !== true
    && safeText(piece?.status_da_peca, 80) !== "cancelado"
    && SCRIPTABLE_PIECE_TYPES.has(safeText(piece?.tipo_de_peca, 80).toLowerCase())
  ).length;
  return pieceTarget || roteiroTaskTarget(task);
}

function pieceWorkflowStatus(value: unknown) {
  const status = safeText(value, 80);
  if (["briefing", "roteiro", "revisao_interna", "revisao"].includes(status)) return "producao";
  if (status === "aprovacao") return "aguardando_aprovacao";
  return status || "producao";
}

function publicStatus(value: unknown) {
  const status = pieceWorkflowStatus(value);
  const labels: Record<string, string> = {
    producao: "Produção",
    aguardando_aprovacao: "Aguardando cliente",
    aprovado: "Aprovado",
    publicado: "Publicado",
    cancelado: "Cancelado",
  };
  return labels[status] || status.replaceAll("_", " ");
}

function cycleWorkflowStatus(value: unknown) {
  const status = safeText(value, 80);
  if (["revisao", "aprovacao", "atrasado"].includes(status)) return "em_andamento";
  return status || "planejamento";
}

function cycleStatus(value: unknown) {
  const status = cycleWorkflowStatus(value);
  const labels: Record<string, string> = {
    planejamento: "Planejamento",
    em_andamento: "Em andamento",
    concluido: "Concluído",
    cancelado: "Cancelado",
  };
  return labels[status] || status.replaceAll("_", " ");
}

function publicTaskStatus(item: any) {
  const raw = safeText(item?.status, 80);
  if (item?.concluida === true || raw === "concluida") return { key: "concluida", label: "Concluída" };
  if (raw === "em_andamento") return { key: "em_andamento", label: "Em andamento" };
  if (raw === "bloqueada") return { key: "bloqueada", label: "Aguardando" };
  if (raw === "cancelada") return { key: "cancelada", label: "Cancelada" };
  return { key: raw || "pendente", label: raw === "pendente" || !raw ? "Pendente" : raw.replaceAll("_", " ") };
}

const PUBLIC_TASK_STAGES = [
  { key: "briefing", label: "Briefing", types: ["briefing"] },
  { key: "planejamento", label: "Planejamento", types: ["planejamento"] },
  { key: "roteiro", label: "Roteiros", types: ["roteiro"] },
  { key: "gravacao", label: "Gravação", types: ["gravacao"] },
  { key: "edicao", label: "Edição", types: ["edicao", "revisao"] },
  { key: "publicacao", label: "Publicação", types: ["publicacao"] },
];

function publicTaskStages(items: any[]) {
  const active = (Array.isArray(items) ? items : []).filter((item: any) => safeText(item?.status, 80) !== "cancelada");
  const claimed = new Set<string>();
  const stages = PUBLIC_TASK_STAGES.flatMap((definition, order) => {
    const members = active.filter((item: any) => definition.types.includes(safeText(item?.tipo, 80)));
    if (!members.length) return [];
    members.forEach((item: any) => claimed.add(String(item?.id || "")));
    const statuses = members.map(publicTaskStatus);
    const done = statuses.every((status) => status.key === "concluida");
    const started = statuses.some((status) => status.key === "em_andamento" || status.key === "concluida");
    const blocked = !started && statuses.some((status) => status.key === "bloqueada");
    const status = done
      ? { key: "concluida", label: "Concluída" }
      : started
        ? { key: "em_andamento", label: "Em andamento" }
        : blocked
          ? { key: "bloqueada", label: "Aguardando" }
          : { key: "pendente", label: "Pendente" };
    return [{
      id: `stage:${definition.key}`,
      title: definition.label,
      type: definition.key,
      order: order + 1,
      statusKey: status.key,
      status: status.label,
      done,
      taskCount: members.length,
    }];
  });

  const extras = active
    .filter((item: any) => !claimed.has(String(item?.id || "")))
    .map((item: any, index: number) => {
      const status = publicTaskStatus(item);
      return {
        id: safeText(item.id, 120) || `stage:extra:${index}`,
        title: safeText(item.titulo || item.tipo || "Etapa", 120),
        type: safeText(item.tipo, 80),
        order: PUBLIC_TASK_STAGES.length + index + 1,
        statusKey: status.key,
        status: status.label,
        done: status.key === "concluida",
        taskCount: 1,
      };
    });

  return [...stages, ...extras];
}

function randomToken() {
  return `${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "")}`;
}

async function portalFilterStrict(
  entity: any,
  query: Record<string, unknown>,
  sort: string,
  limit: number,
) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const rows = await entity.filter(query, sort, limit);
      if (!Array.isArray(rows) || rows.length >= limit) throw new Error("PORTAL_READ_INCOMPLETE");
      return rows;
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 80));
    }
  }
  throw lastError || new Error("PORTAL_READ_FAILED");
}

async function portalCredentials(entities: any, empresaId: string, clientId: string) {
  const rows = await portalFilterStrict(
    entities.ClientPortalCredential,
    { empresa_id: empresaId, cliente_id: clientId },
    "-pin_updated_at",
    100,
  );
  if (rows.some((item: any) => !item?.id || String(item.empresa_id || "") !== empresaId || String(item.cliente_id || "") !== clientId)) throw new Error("PORTAL_CREDENTIAL_SCOPE_MISMATCH");
  return [...rows].sort((a: any, b: any) => {
    const aLastLogin = safeText(a?.last_login_at, 80);
    const bLastLogin = safeText(b?.last_login_at, 80);
    if (Boolean(aLastLogin) !== Boolean(bLastLogin)) return bLastLogin ? 1 : -1;
    return bLastLogin.localeCompare(aLastLogin)
      || safeText(b?.pin_updated_at, 80).localeCompare(safeText(a?.pin_updated_at, 80))
      || safeText(b?.created_at, 80).localeCompare(safeText(a?.created_at, 80))
      || safeText(b?.id, 120).localeCompare(safeText(a?.id, 120));
  });
}

async function portalCredential(entities: any, empresaId: string, clientId: string) {
  const rows = await portalCredentials(entities, empresaId, clientId);
  return rows[0] || null;
}

async function consolidatePortalCredentials(entities: any, empresaId: string, clientId: string, keepId: string) {
  if (!keepId) return;
  const rows = await portalCredentials(entities, empresaId, clientId);
  const duplicates = rows.filter((item: any) => safeText(item?.id, 120) && safeText(item.id, 120) !== keepId);
  await Promise.all(duplicates.map((item: any) =>
    entities.ClientPortalCredential.delete(String(item.id)).catch(() => undefined)));
}

function portalLoginIdentity(client: any) {
  const email = safeText(client?.email, 240).toLowerCase();
  const cpf = safeText(client?.cpf, 40).replace(/\D/g, "");
  const cnpj = safeText(client?.cnpj, 40).replace(/\D/g, "");
  return {
    email_normalized: email,
    cpf_normalized: cpf.length === 11 ? cpf : "",
    cnpj_normalized: cnpj.length === 14 ? cnpj : "",
  };
}

function formatCpf(value: string) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 11 ? digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : digits;
}

function formatCnpj(value: string) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 14 ? digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : digits;
}

function maskedPortalLoginLabel(client: any) {
  const email = safeText(client?.email, 240);
  if (email.includes("@")) {
    const [name, domain] = email.split("@");
    const visible = name.length <= 2 ? name.slice(0, 1) : name.slice(0, 2);
    return `${visible}•••@${domain}`;
  }
  const doc = safeText(client?.cpf || client?.cnpj, 40).replace(/\D/g, "");
  if (doc.length === 11) return `CPF •••.${doc.slice(3, 6)}.${doc.slice(6, 9)}-••`;
  if (doc.length === 14) return `CNPJ ••.${doc.slice(2, 5)}.${doc.slice(5, 8)}/${doc.slice(8, 12)}-••`;
  return safeText(client?.nome_fantasia || client?.nome || "Cliente", 160);
}

async function findPortalClientsByIdentifier(entities: any, identifier: string) {
  const raw = safeText(identifier, 240);
  const lower = raw.toLowerCase();
  const digits = raw.replace(/\D/g, "");
  const queries: Record<string, string>[] = [];
  if (lower.includes("@")) {
    queries.push({ email: raw }, { email: lower });
  } else if (digits.length === 11) {
    queries.push({ cpf: digits }, { cpf: formatCpf(digits) });
  } else if (digits.length === 14) {
    queries.push({ cnpj: digits }, { cnpj: formatCnpj(digits) });
  } else {
    return [];
  }

  const found = new Map<string, any>();
  for (const query of queries) {
    const rows = await entities.Cliente.filter(query, "-created_date", 50).catch(() => []);
    for (const item of Array.isArray(rows) ? rows : []) {
      const id = safeText(item?.id, 120);
      if (id) found.set(id, item);
    }
  }
  return [...found.values()];
}

async function portalCompanyActive(entities: any, empresaId: string) {
  const company = await entities.Empresa.get(empresaId);
  return Boolean(company && String(company.id) === empresaId && company.status === "ativa" && company.arquivado !== true);
}

async function availablePortalTargets(entities: any, empresaId: string, clientId: string) {
  if (!await portalCompanyActive(entities, empresaId)) return null;
  const today = portalDateKey();
  const currentMonthRef = today.slice(0, 7);
  const client = await entities.Cliente.get(clientId);
  if (!client || String(client.id) !== clientId || String(client.empresa_id) !== empresaId || client.arquivado === true) return null;
  const [cycleRows, projectRows] = await Promise.all([
    portalFilterStrict(entities.CicloMensal, { empresa_id: empresaId, cliente_id: clientId }, "-mes_referencia", 500),
    entities.Projeto?.filter ? portalFilterStrict(entities.Projeto, { empresa_id: empresaId, cliente_id: clientId }, "-data_inicio", 500) : Promise.resolve([]),
  ]);
  const allCycles = cycleRows.filter((item: any) => samePortalOwner(item, empresaId, clientId)).sort((a: any,b: any) => String(b.mes_referencia || "").localeCompare(String(a.mes_referencia || "")));
  const contracts = new Map<string, any>();
  const eligibleCycles: any[] = [];
  for (const row of allCycles) {
    const target = await eligiblePortalTarget(entities, String(row.id), empresaId, clientId, today, contracts, row);
    if (target) eligibleCycles.push(target);
  }
  const projects: any[] = [];
  for (const row of projectRows.filter((item: any) => samePortalOwner(item, empresaId, clientId))) {
    const target = await eligiblePortalTarget(entities, "project:" + row.id, empresaId, clientId, today, contracts, row);
    if (target) projects.push(target);
  }
  const currentCycle = eligibleCycles.find(item => item.arquivado !== true && item.mes_referencia === currentMonthRef)
    || eligibleCycles.find(item => item.arquivado !== true && item.mes_referencia <= currentMonthRef)
    || projects[0]
    || [...eligibleCycles].reverse().find(item => item.arquivado !== true && ["em_andamento","revisao","aprovacao"].includes(item.status_do_ciclo))
    || eligibleCycles.find(item => item.arquivado === true && item.mes_referencia <= currentMonthRef);
  const cycles = [...eligibleCycles.filter(item => item.mes_referencia <= currentMonthRef || String(item.id) === String(currentCycle?.id)), ...projects];
  return { cycles, allCycles, eligibleCycles, currentCycle, currentMonthRef };
}

async function ensurePortalShareForClient(entities: any, empresaId: string, clientId: string) {
  const targets = await availablePortalTargets(entities, empresaId, clientId);
  if (!targets?.currentCycle) return null;
  const shares = await portalFilterStrict(entities.CycleShare, { empresa_id: empresaId, client_id: clientId, enabled: true }, "created_at", 20);
  const existing = shares.find((item: any) => String(item.empresa_id) === empresaId && String(item.client_id) === clientId && item.enabled === true && portalShareAnchor(item));
  if (existing) return existing;
  const anchor = targets.currentCycle;
  return entities.CycleShare.create({
    empresa_id: empresaId, client_id: clientId,
    ...(anchor.portal_kind === "project" ? { project_id: anchor.portal_project_id } : { cycle_id: String(anchor.id) }),
    token: randomToken(), enabled: true, created_at: new Date().toISOString(), created_by_user_id: "portal_global",
  });
}

async function portalLoginCandidateFromHandle(entities: any, handle: string, secret: string) {
  const decoded = await verifyPortalLoginHandle(handle, secret);
  if (!decoded?.empresaId || !decoded?.clientId) return null;
  const [client, credential] = await Promise.all([
    entities.Cliente.get(decoded.clientId).catch(() => null),
    portalCredential(entities, decoded.empresaId, decoded.clientId),
  ]);
  if (!client || String(client.id) !== decoded.clientId || String(client.empresa_id || "") !== decoded.empresaId || client.arquivado === true || !credential?.pin_hash || !await portalCompanyActive(entities, decoded.empresaId)) return null;
  if (safeText(credential.pin_updated_at, 80) !== decoded.pinUpdatedAt) return null;
  return { client, credential, empresaId: decoded.empresaId, clientId: decoded.clientId };
}

async function resolvePortalContext(entities: any, token: string) {
  const shares = await portalFilterStrict(entities.CycleShare, { token, enabled: true }, "created_at", 20);
  const matches = shares.filter((item: any) => item.token === token && item.enabled === true);
  if (matches.length !== 1) return null;
  const share = matches[0];
  const empresaId = safeText(share.empresa_id, 120);
  const anchorId = portalShareAnchor(share);
  if (!empresaId || !anchorId || (share.project_id && share.cycle_id)) return null;
  const anchor = await rawPortalTarget(entities, anchorId);
  const clientId = safeText(share.client_id || anchor?.cliente_id, 120);
  if (!clientId || (anchor && !samePortalOwner(anchor, empresaId, clientId)) || (!anchor && !share.client_id)) return null;
  if (!share.client_id) {
    await entities.CycleShare.update(share.id, { client_id: clientId });
    share.client_id = clientId;
  }
  const targets = await availablePortalTargets(entities, empresaId, clientId);
  if (!targets?.currentCycle) return null;
  return { share, empresaId, clientId, anchorCycle: targets.currentCycle, ...targets };
}

function selectedPortalCycle(context: any, body: any) {
  const requested = safeText(body?.cycleId, 120);
  if (requested) return (Array.isArray(context?.cycles) ? context.cycles : []).find((item: any) => String(item.id || "") === requested) || null;
  return context?.currentCycle || null;
}

async function resolvePortalActionContext(entities: any, token: string, requestedCycleId: string) {
  const context = await resolvePortalContext(entities, token);
  const cycle = context && selectedPortalCycle(context, { cycleId: requestedCycleId });
  return cycle ? { ...context, cycle } : null;
}

async function requirePortalSession(entities: any, body: any, share: any, cycle: any) {
  const token = safeText(body?.token, 200);
  const clientId = safeText(share?.client_id || cycle?.cliente_id, 120);
  const cycleId = safeText(portalShareAnchor(share), 120);
  const empresaId = safeText(share?.empresa_id, 120);
  const credential = await portalCredential(entities, empresaId, clientId);
  if (!credential?.pin_hash || !credential?.pin_updated_at) return { ok: false, response: Response.json({ error: "O acesso por PIN ainda não foi configurado para este cliente.", code: "PORTAL_PIN_NOT_CONFIGURED" }, { status: 423 }) };
  const secret = portalPinSecret();
  if (!secret) return { ok: false, response: Response.json({ error: "A segurança do Portal do Cliente não está configurada.", code: "PORTAL_PIN_SECURITY_NOT_CONFIGURED" }, { status: 503 }) };
  const valid = await verifyPortalSession(safeText(body?.session, 2000), { token, clientId, cycleId, pinUpdatedAt: credential.pin_updated_at }, secret);
  if (!valid) return { ok: false, response: Response.json({ error: "Informe o PIN para acessar o portal.", code: "PORTAL_PIN_REQUIRED" }, { status: 401 }) };
  return { ok: true, credential };
}

async function sha256Hex(value: unknown) {
  const data = new TextEncoder().encode(String(value ?? ""));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Hex(secret: string, value: unknown) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(String(value ?? "")));
  return Array.from(new Uint8Array(signature)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function latestIssuedContractDocument(entities: any, empresaId: string, cycle: any) {
  const contractId = safeText(cycle?.contrato_id, 120);
  const clientId = safeText(cycle?.cliente_id, 120);
  if (!contractId || !clientId || !empresaId) return null;

  const direct = await entities.ContratoDocumento.filter({
    empresa_id: empresaId,
    contrato_id: contractId,
    cliente_id: clientId,
    status_documento: "emitido",
  }, "-generated_at", 20).catch(() => []);
  const directDocument = Array.isArray(direct) ? direct[0] : null;
  if (directDocument) return directDocument;

  const consolidated = await entities.ContratoDocumento.filter({
    empresa_id: empresaId,
    cliente_id: clientId,
    tipo_documento: "consolidado",
    status_documento: "emitido",
  }, "-generated_at", 50).catch(() => []);
  return (Array.isArray(consolidated) ? consolidated : []).find((item: any) => (
    Array.isArray(item?.contratos_ids) && item.contratos_ids.map(String).includes(contractId)
  )) || null;
}

async function activeContractAcceptance(entities: any, empresaId: string, documentId: string) {
  if (!empresaId || !documentId) return null;
  const rows = await entities.ContratoAceiteEletronico.filter({
    empresa_id: empresaId,
    contrato_documento_id: documentId,
    status: "aceito",
  }, "-aceito_em", 5).catch(() => []);
  return Array.isArray(rows) ? rows[0] || null : null;
}

function publicAcceptance(item: any) {
  if (!item) return null;
  return {
    id: safeText(item.id, 120),
    acceptedAt: safeText(item.aceito_em, 80),
    signerName: safeText(item.signatario_nome, 240),
    signerDocument: safeText(item.signatario_documento, 80),
    authMethod: safeText(item.auth_method, 80),
    evidenceHash: safeText(item.evidence_hash, 120),
  };
}

function publicContractSummary(document: any, acceptance: any) {
  if (!document) return { available: false };
  return {
    available: true,
    documentId: safeText(document.id, 120),
    contractId: safeText(document.contrato_id, 120),
    number: safeText(document.numero_contrato, 180),
    name: safeText(document.nome_contrato, 240),
    version: safeText(document.document_version, 180),
    templateVersion: safeText(document.template_version, 120),
    issuedAt: safeText(document.generated_at, 80),
    documentHash: safeText(document.document_hash, 120),
    accepted: Boolean(acceptance),
    acceptance: publicAcceptance(acceptance),
  };
}

function publicContractDocument(document: any, acceptance: any) {
  if (!document) return null;
  return {
    id: safeText(document.id, 120),
    contrato_id: safeText(document.contrato_id, 120),
    cliente_id: safeText(document.cliente_id, 120),
    numero_contrato: safeText(document.numero_contrato, 180),
    nome_contrato: safeText(document.nome_contrato, 240),
    tipo_documento: safeText(document.tipo_documento || "individual", 40),
    contratos_ids: Array.isArray(document.contratos_ids) ? document.contratos_ids : [],
    consolidacao_chave: safeText(document.consolidacao_chave, 240),
    contratos_snapshot: Array.isArray(document.contratos_snapshot) ? document.contratos_snapshot : [],
    document_version: safeText(document.document_version, 180),
    template_version: safeText(document.template_version, 120),
    generated_at: safeText(document.generated_at, 80),
    generated_by: safeText(document.generated_by, 180),
    generated_by_name: safeText(document.generated_by_name, 240),
    contratada_snapshot: document.contratada_snapshot || {},
    contratante_snapshot: document.contratante_snapshot || {},
    scope_snapshot: document.scope_snapshot || {},
    financial_snapshot: document.financial_snapshot || {},
    term_snapshot: document.term_snapshot || {},
    clauses_options_snapshot: document.clauses_options_snapshot || {},
    document_hash: safeText(document.document_hash, 120),
    status_documento: safeText(document.status_documento, 40),
    acceptance: publicAcceptance(acceptance),
  };
}

const CONTRACT_ACCEPTANCE_TERM = "Declaro que li o contrato apresentado, confirmo que esta é a versão que desejo aceitar e manifesto minha concordância eletrônica com seus termos.";

function driveUrl(id: unknown, resourceKey?:string) {
  const value = safeText(id, 200);
  if(!value)return "";
  const url=`https://drive.google.com/drive/folders/${encodeURIComponent(value)}`;
  return resourceKey?`${url}?resourcekey=${encodeURIComponent(resourceKey)}`:url;
}

const portalReaderSyncCache = new Map<string, number>();

async function ensurePortalFolderReaderBestEffort(base44: any, empresaId: string, folderId: unknown) {
  const id = safeText(folderId, 200);
  if (!empresaId || !id) return false;
  const now = Date.now();
  const cacheKey = `${empresaId}:${id}`;
  const cachedUntil = portalReaderSyncCache.get(cacheKey) || 0;
  if (cachedUntil > now) return true;

  try {
    const { accessToken } = await getCompanyGoogleAccess({
      entities: base44.asServiceRole.entities,
      empresaId,
      requireService: "drive",
    });
    const permissionParams = new URLSearchParams({
      fields: "permissions(id,type,role,allowFileDiscovery)",
      supportsAllDrives: "true",
    });
    const listResponse = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/permissions?${permissionParams}`,
      { headers: { authorization: `Bearer ${accessToken}` } },
    );
    if (!listResponse.ok) return false;

    const data = await listResponse.json().catch(() => ({}));
    if (!Array.isArray(data?.permissions)) return false;
    const permissions = data.permissions;
    const existing = permissions.find((permission: any) => permission?.type === "anyone");
    let writeResponse: Response | null = null;

    if (existing?.id && (existing.role !== "reader" || existing.allowFileDiscovery === true)) {
      const params = new URLSearchParams({ supportsAllDrives: "true" });
      writeResponse = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/permissions/${encodeURIComponent(existing.id)}?${params}`,
        {
          method: "PATCH",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify({ role: "reader", allowFileDiscovery: false }),
        },
      );
    } else if (!existing?.id) {
      const params = new URLSearchParams({ supportsAllDrives: "true" });
      writeResponse = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/permissions?${params}`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify({ type: "anyone", role: "reader", allowFileDiscovery: false }),
        },
      );
    }

    if (writeResponse) {
      if (!writeResponse.ok) return false;
      // A successful write alone is not evidence of effective access.
      const check = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/permissions?${permissionParams}`,
        { headers: { authorization: `Bearer ${accessToken}` } },
      );
      if (!check.ok) return false;
      const verified = await check.json();
      if (!Array.isArray(verified?.permissions) || !verified.permissions.some((p:any)=>p.type==="anyone"&&p.role==="reader"&&p.allowFileDiscovery!==true)) return false;
    }
    portalReaderSyncCache.set(cacheKey, now + 5 * 60 * 1000);
    return true;
  } catch (error: any) {
    console.warn("[portal-reader-sync]", safeText(error?.code || error?.message || "unknown", 240));
    return false;
  }
}

async function projectPortalMedia(base44:any, empresaId:string, cycle:any, includeRaw = true):Promise<Awaited<ReturnType<typeof resolveProjectPortalFolders>>> {
  try {
    if(!cycle.driveFolderId)return {deliverablesId:"",rawFolders:[]};
    const client=await base44.asServiceRole.entities.Cliente.get(String(cycle.cliente_id||""));
    if(!client?.id||String(client.id)!==String(cycle.cliente_id||"")||String(client.empresa_id||"")!==empresaId||client.arquivado===true||!client.driveFolderId)return {deliverablesId:"",rawFolders:[]};
    const {accessToken}=await getCompanyGoogleAccess({entities:base44.asServiceRole.entities,empresaId,requireService:"drive"});
    const headers={authorization:"Bearer "+accessToken};
    const fields="id,name,mimeType,parents,trashed,appProperties,webViewLink,resourceKey";
    const getFolder=async(id:string)=>{
      const params=new URLSearchParams({fields,supportsAllDrives:"true"});
      const response=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id)+"?"+params,{headers});
      return response.ok?await response.json():null;
    };
    const listChildren=async(id:string)=>{
      if(!/^[A-Za-z0-9_-]+$/.test(id))throw Error("INVALID_FOLDER");
      const rows:any[]=[];
      let pageToken="";
      for(let page=0;page<30;page++){
        const params=new URLSearchParams({q:"'"+id+"' in parents and trashed = false",fields:"nextPageToken,incompleteSearch,files("+fields+")",pageSize:"100",spaces:"drive",supportsAllDrives:"true",includeItemsFromAllDrives:"true"});
        if(pageToken)params.set("pageToken",pageToken);
        const response=await fetch("https://www.googleapis.com/drive/v3/files?"+params,{headers});
        if(!response.ok)throw Error("DRIVE_LIST_FAILED");
        const data=await response.json();
        if(data.incompleteSearch===true||!Array.isArray(data.files))throw Error("DRIVE_LIST_INVALID");
        rows.push(...data.files);
        pageToken=safeText(data.nextPageToken,2000);
        if(!pageToken)return rows;
      }
      throw Error("DRIVE_LIST_INCOMPLETE");
    };
    return await resolveProjectPortalFolders({...cycle,clientDriveFolderId:client.driveFolderId},{getFolder,listChildren,ensureReader:(id)=>ensurePortalFolderReaderBestEffort(base44,empresaId,id)},includeRaw);
  }catch{
    return {deliverablesId:"",rawFolders:[]};
  }
}

function scriptClientPdfUrl(item: any) {
  const clientUrl = safeText(item?.drive_cliente_pdf_url, 5000);
  if (clientUrl) return clientUrl;
  const productionUrl = safeText(item?.drive_producao_pdf_url, 5000);
  return productionUrl ? "" : safeText(item?.drive_pdf_url, 5000);
}

function scriptApprovalStatus(value: unknown) {
  const status = safeText(value, 80);
  return ["aguardando_cliente", "ajuste_solicitado", "aprovado"].includes(status) ? status : "aguardando_cliente";
}

function isVideoDeliverable(item: any) {
  return ["video_curto", "reels", "storytelling", "video_institucional"].includes(safeText(item?.tipo_de_peca, 80));
}

function safeDriveFileUrl(value: unknown) {
  const url = safeText(value, 5000);
  return /^https:\/\/drive\.google\.com\//i.test(url) ? url : "";
}

async function listDeliverableFiles(base44: any, empresaId: string, folderId: unknown) {
  const id = safeText(folderId, 200);
  if (!id || !empresaId) return [];
  try {
    const { accessToken } = await getCompanyGoogleAccess({ entities: base44.asServiceRole.entities, empresaId, requireService: "drive" });
    const listChildren = async (parentId: string) => {
      const escaped = parentId.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const params = new URLSearchParams({
        q: `'${escaped}' in parents and trashed = false`,
        fields: "nextPageToken,files(id,name,mimeType,size,webViewLink,webContentLink,thumbnailLink,modifiedTime,appProperties)",
        orderBy: "folder,name_natural",
        pageSize: "100",
        spaces: "drive",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      const rows:any[]=[];
      for(let page=0;page<30;page++){
        const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, { headers: { authorization: `Bearer ${accessToken}` } });
        if (!response.ok) return [];
        const data = await response.json();
        if(!Array.isArray(data?.files))return [];
        rows.push(...data.files);
        if(!data.nextPageToken)return rows;
        params.set("pageToken",String(data.nextPageToken));
      }
      return [];
    };
    const rootItems = await listChildren(id);
    const files: any[] = [];
    for (const item of rootItems) {
      const isFolder = String(item?.mimeType || "") === "application/vnd.google-apps.folder";
      if (!isFolder) {
        files.push({ ...item, category: "", parentFolderUrl: "", parentFolderId: "" });
        continue;
      }
      const category = googleText(item?.name, 120);
      const parentFolderId = googleText(item?.id, 200);
      const parentFolderUrl = googleText(item?.webViewLink, 5000) || driveUrl(parentFolderId);
      for (const child of await listChildren(parentFolderId)) {
        if (String(child?.mimeType || "") !== "application/vnd.google-apps.folder") {
          files.push({ ...child, category, parentFolderUrl, parentFolderId });
        }
      }
    }
    return files.map((item: any) => ({
      id: safeText(item?.id, 200),
      name: safeText(item?.name, 300),
      mimeType: safeText(item?.mimeType, 200),
      size: Number(item?.size || 0),
      url: safeText(item?.webViewLink, 5000),
      thumbnailUrl: safeText(item?.thumbnailLink, 5000),
      contentUrl: safeText(item?.webContentLink, 5000),
      modifiedTime: safeText(item?.modifiedTime, 80),
      category: safeText(item?.category, 160),
      parentFolderUrl: safeText(item?.parentFolderUrl, 5000),
      parentFolderId: safeText(item?.parentFolderId, 200),
      pieceId: safeText(item?.appProperties?.nextos_piece_id, 120),
      target: safeText(item?.appProperties?.nextos_target, 80),
      uploadId: safeText(item?.appProperties?.nextos_upload_id, 160),
      isFolder: false,
    }));
  } catch {
    return [];
  }
}

function safeAmount(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function effectiveFinancialStatus(item: any) {
  const status = safeText(item?.status_pagamento, 40);
  if (["pago", "cancelado", "parcial"].includes(status)) return status;
  const due = safeText(item?.data_vencimento, 30).slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(due) && due < today) return "atrasado";
  return status || "pendente";
}

function financialStatus(value: unknown) {
  const status = safeText(value, 40);
  const labels: Record<string, string> = {
    pendente: "A vencer",
    parcial: "Pago parcialmente",
    atrasado: "Vencido",
    pago: "Pago",
  };
  return labels[status] || status.replaceAll("_", " ");
}

function referencedFinancialId(item: any) {
  const candidates = [safeText(item?.registro_financeiro, 500), safeText(item?.descricao, 1000)];
  for (const candidate of candidates) {
    const directReceipt = candidate.match(/(?:RECEBIMENTO|ESTORNO)\s*\|\s*([a-zA-Z0-9_-]{8,})\s*\|/i);
    if (directReceipt?.[1]) return directReceipt[1];
  }
  return "";
}

function portalFinanceCutoff(context: any) {
  const todayMonth = portalDateKey().slice(0, 7);
  const cycles = (Array.isArray(context?.eligibleCycles) ? context.eligibleCycles : [])
    .filter((item: any) => item.arquivado !== true && item.status_do_ciclo !== "cancelado"
      && /^\d{4}-\d{2}$/.test(safeText(item.mes_referencia, 20)));
  const active = cycles.filter((item: any) => ["em_andamento", "revisao", "aprovacao"].includes(safeText(item.status_do_ciclo, 30)));
  const activeNow = active.filter((item: any) => item.mes_referencia <= todayMonth)
    .sort((a: any, b: any) => String(b.mes_referencia).localeCompare(String(a.mes_referencia)))[0];
  // Planejamento futuro nao antecipa dividas. So um ciclo realmente ativo
  // permite avancar, caso nao haja outro ciclo corrente em andamento.
  const activeFuture = !activeNow ? active
    .filter((item: any) => item.mes_referencia > todayMonth)
    .sort((a: any, b: any) => String(a.mes_referencia).localeCompare(String(b.mes_referencia)))[0] : null;
  const lastCompleted = cycles.filter((item: any) =>
    item.status_do_ciclo === "concluido" && item.mes_referencia <= todayMonth)
    .sort((a: any, b: any) => String(b.mes_referencia).localeCompare(String(a.mes_referencia)))[0];
  // Na ausencia de ciclo ativo, preservar apenas o historico ja concluido:
  // um ciclo "planejamento" nao libera nem parcelas com vencimento no mes de hoje.
  return safeText(activeNow?.mes_referencia || activeFuture?.mes_referencia
    || lastCompleted?.mes_referencia, 20);
}

function financialCompetency(item: any, byId: Map<string, any>, cycleMonth: string, cycleMonths: Map<string, string>, contract?: any) {
  const contractCompetency = (record: any) => {
    const sameContract = contract?.id && String(record?.contrato_id || "") === String(contract.id);
    const index = Number(record?.recorrencia_indice || 0);
    if (!sameContract || !Number.isInteger(index) || index < 1) return "";
    return safeText(contractPeriodAtIndex(contract, index - 1)?.monthRef, 20);
  };

  const referenceId = referencedFinancialId(item);
  const source = referenceId ? byId.get(referenceId) : null;
  const sourceContractMonth = contractCompetency(source);
  if (/^\d{4}-\d{2}$/.test(sourceContractMonth)) return sourceContractMonth;
  const sourceMonth = safeText(source?.data_vencimento, 30).slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(sourceMonth)) return sourceMonth;

  const linkedCycleMonth = cycleMonths.get(String(item?.ciclo_mensal_id || "")) || "";
  if (/^\d{4}-\d{2}$/.test(linkedCycleMonth)) return linkedCycleMonth;
  const directContractMonth = contractCompetency(item);
  if (/^\d{4}-\d{2}$/.test(directContractMonth)) return directContractMonth;
  const dueMonth = safeText(item?.data_vencimento, 30).slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(dueMonth)) return dueMonth;
  return cycleMonth;
}

async function handlePortalRequest(
  request: Request,
  createClient: (request: Request) => any = createClientFromRequest,
) {
  const base44 = createClient(request);
  try {
    const body = await request.json().catch(() => ({}));
    const operation = safeText(body?.operation, 80);
    const entities = base44.asServiceRole.entities;

    if (operation === "portal_login") {
      const pin = safeText(body?.pin, 10);
      if (!validPortalPin(pin)) {
        return Response.json({ error: "Digite os 4 números do PIN.", code: "PORTAL_PIN_INVALID_FORMAT" }, { status: 400 });
      }
      const secret = portalPinSecret();
      if (!secret) {
        return Response.json({ error: "A segurança do Portal do Cliente não está configurada.", code: "PORTAL_PIN_SECURITY_NOT_CONFIGURED" }, { status: 503 });
      }

      const rememberedHandle = safeText(body?.handle, 3000);
      const selectedClientId = safeText(body?.clientId, 120);
      let candidates: any[] = [];
      if (rememberedHandle) {
        const candidate = await portalLoginCandidateFromHandle(entities, rememberedHandle, secret);
        if (candidate) candidates = [candidate];
      } else {
        const identifier = safeText(body?.identifier, 240);
        const clients = await findPortalClientsByIdentifier(entities, identifier);
        for (const client of clients) {
          const empresaId = safeText(client?.empresa_id, 120);
          const clientId = safeText(client?.id, 120);
          if (!empresaId || !clientId || client.arquivado === true || !await portalCompanyActive(entities, empresaId)) continue;
          const credential = await portalCredential(entities, empresaId, clientId);
          if (credential?.pin_hash) candidates.push({ client, credential, empresaId, clientId });
        }
      }
      if (selectedClientId) candidates = candidates.filter((item) => item.clientId === selectedClientId);

      if (!candidates.length) {
        return Response.json({ error: "Dados de acesso inválidos.", code: "PORTAL_LOGIN_INVALID" }, { status: 401 });
      }

      let verified: any[] = [];
      let allLocked = true;
      for (const candidate of candidates) {
        const lockedUntil = Date.parse(safeText(candidate.credential?.locked_until, 80));
        if (Number.isFinite(lockedUntil) && lockedUntil > Date.now()) continue;
        allLocked = false;
        if (await verifyPortalPin(pin, candidate.clientId, candidate.credential.pin_hash, secret)) verified.push(candidate);
      }

      if (!verified.length) {
        if (allLocked) {
          return Response.json({ error: "Muitas tentativas. Aguarde 10 minutos e tente novamente.", code: "PORTAL_PIN_LOCKED" }, { status: 429 });
        }
        await Promise.all(candidates.map(async (candidate) => {
          const lockedUntil = Date.parse(safeText(candidate.credential?.locked_until, 80));
          if (Number.isFinite(lockedUntil) && lockedUntil > Date.now()) return;
          const attempts = Math.max(0, Number(candidate.credential.failed_attempts || 0)) + 1;
          await entities.ClientPortalCredential.update(candidate.credential.id, {
            failed_attempts: attempts >= 5 ? 0 : attempts,
            last_failed_at: new Date().toISOString(),
            locked_until: attempts >= 5 ? new Date(Date.now() + 10 * 60_000).toISOString() : "",
          }).catch(() => undefined);
        }));
        return Response.json({ error: "Dados de acesso inválidos.", code: "PORTAL_LOGIN_INVALID" }, { status: 401 });
      }

      const requestedCycleId = safeText(body?.cycleId, 120);
      if (requestedCycleId) {
        const requestedCycle = await rawPortalTarget(entities, requestedCycleId);
        if (!requestedCycle) {
          return Response.json({
            error: "Este link não está disponível para este acesso.",
            code: "PORTAL_CYCLE_ACCOUNT_MISMATCH",
          }, { status: 409, headers: { "cache-control": "no-store" } });
        }
        verified = verified.filter((candidate) =>
          candidate.clientId === safeText(requestedCycle?.cliente_id, 120)
          && candidate.empresaId === safeText(requestedCycle?.empresa_id, 120));
        if (!verified.length) {
          return Response.json({
            error: "Este link pertence a outro acesso. Entre com os dados do cliente que recebeu este link.",
            code: "PORTAL_CYCLE_ACCOUNT_MISMATCH",
          }, { status: 409, headers: { "cache-control": "no-store" } });
        }
      }

      if (verified.length > 1 && !selectedClientId) {
        const accounts = [];
        for (const candidate of verified) {
          const company = entities.Empresa?.get ? await entities.Empresa.get(candidate.empresaId).catch(() => null) : null;
          accounts.push({
            clientId: candidate.clientId,
            label: safeText(company?.nome_fantasia || company?.nome || candidate.client?.nome_fantasia || candidate.client?.nome || "Conta", 160),
          });
        }
        return Response.json({ ok: true, requiresSelection: true, accounts }, { headers: { "cache-control": "no-store" } });
      }

      const chosen = verified[0];
      await consolidatePortalCredentials(entities, chosen.empresaId, chosen.clientId, safeText(chosen.credential?.id, 120));
      const share = await ensurePortalShareForClient(entities, chosen.empresaId, chosen.clientId);
      if (!share?.token || !portalShareAnchor(share)) {
        return Response.json({ error: "Seu Portal não possui acompanhamento com acesso vigente.", code: "PORTAL_NO_CYCLE" }, { status: 404 });
      }
      const loginContext = await resolvePortalContext(entities, share.token);
      if (!loginContext || (requestedCycleId && !selectedPortalCycle(loginContext, { cycleId: requestedCycleId }))) return Response.json({ error: "Este acompanhamento não está disponível para este acesso.", code: "PORTAL_CYCLE_ACCOUNT_MISMATCH" }, { status: 409 });

      const timestamp = new Date().toISOString();
      await entities.ClientPortalCredential.update(chosen.credential.id, {
        failed_attempts: 0,
        last_failed_at: "",
        locked_until: "",
        last_login_at: timestamp,
        ...portalLoginIdentity(chosen.client),
      }).catch(() => undefined);

      const session = await issuePortalSession({
        token: share.token,
        clientId: chosen.clientId,
        cycleId: safeText(portalShareAnchor(share), 120),
        pinUpdatedAt: chosen.credential.pin_updated_at,
        secret,
        ttlSeconds: 604800,
      });
      const handle = await issuePortalLoginHandle({
        empresaId: chosen.empresaId,
        clientId: chosen.clientId,
        pinUpdatedAt: chosen.credential.pin_updated_at,
        secret,
      });
      return Response.json({
        ok: true,
        token: share.token,
        session,
        handle,
        expiresIn: 604800,
        loginLabel: maskedPortalLoginLabel(chosen.client),
        clientName: safeText(chosen.client?.nome_fantasia || chosen.client?.nome || "Cliente", 160),
      }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }

    if (operation === "portal_resume") {
      const token = safeText(body?.token, 200);
      const session = safeText(body?.session, 2000);
      if (!token || !session) return Response.json({ ok: false, code: "PORTAL_SESSION_REQUIRED" }, { status: 401 });
      const context = await resolvePortalContext(entities, token);
      if (!context?.share) return Response.json({ ok: false, code: "PORTAL_SESSION_INVALID" }, { status: 401 });
      const access = await requirePortalSession(entities, { token, session }, context.share, context.anchorCycle);
      if (!access.ok) return access.response;
      const client = await entities.Cliente.get(context.clientId).catch(() => null);
      const requestedCycleId = safeText(body?.cycleId, 120);
      let cycleAllowed = true;
      if (requestedCycleId) {
        cycleAllowed = Boolean(selectedPortalCycle(context, { cycleId: requestedCycleId }));
      }
      return Response.json({
        ok: true,
        cycleAllowed,
        clientName: safeText(client?.nome_fantasia || client?.nome || "Cliente", 160),
        loginLabel: maskedPortalLoginLabel(client),
      }, { headers: { "cache-control": "no-store" } });
    }

    if (operation === "verify_pin") {
      const token = safeText(body?.token, 200);
      const pin = safeText(body?.pin, 10);
      if (!token || !validPortalPin(pin)) return Response.json({ error: "Digite os 4 números do PIN.", code: "PORTAL_PIN_INVALID_FORMAT" }, { status: 400 });
      const context = await resolvePortalContext(entities, token);
      if (!context?.share) return Response.json({ error: "Este link não está mais disponível.", code: "PORTAL_SHARE_NOT_FOUND" }, { status: 404 });
      const { share, empresaId, clientId, anchorCycle: cycle } = context;
      const credential = await portalCredential(entities, empresaId, clientId);
      if (!credential?.pin_hash) return Response.json({ error: "O PIN deste cliente ainda não foi configurado.", code: "PORTAL_PIN_NOT_CONFIGURED" }, { status: 423 });
      const lockedUntil = Date.parse(safeText(credential.locked_until, 80));
      if (Number.isFinite(lockedUntil) && lockedUntil > Date.now()) return Response.json({ error: "Muitas tentativas. Aguarde alguns minutos e tente novamente.", code: "PORTAL_PIN_LOCKED" }, { status: 429 });
      const secret = portalPinSecret();
      if (!secret) return Response.json({ error: "A segurança do Portal do Cliente não está configurada.", code: "PORTAL_PIN_SECURITY_NOT_CONFIGURED" }, { status: 503 });
      const matches = await verifyPortalPin(pin, clientId, credential.pin_hash, secret);
      if (!matches) {
        const attempts = Math.max(0, Number(credential.failed_attempts || 0)) + 1;
        const lock = attempts >= 5 ? new Date(Date.now() + 10 * 60_000).toISOString() : "";
        await entities.ClientPortalCredential.update(credential.id, { failed_attempts: attempts >= 5 ? 0 : attempts, last_failed_at: new Date().toISOString(), locked_until: lock });
        return Response.json({ error: attempts >= 5 ? "Muitas tentativas. Aguarde 10 minutos." : "PIN incorreto.", code: attempts >= 5 ? "PORTAL_PIN_LOCKED" : "PORTAL_PIN_INCORRECT", attemptsRemaining: Math.max(0, 5 - attempts) }, { status: attempts >= 5 ? 429 : 401 });
      }
      await entities.ClientPortalCredential.update(credential.id, { failed_attempts: 0, last_failed_at: "", locked_until: "" });
      const session = await issuePortalSession({ token, clientId, cycleId: safeText(portalShareAnchor(share), 120), pinUpdatedAt: credential.pin_updated_at, secret });
      return Response.json({ ok: true, session, expiresIn: 43200 }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }

    if (["public_contract_document", "public_contract_accept"].includes(operation)) {
      const token = safeText(body?.token, 200);
      if (!token) return Response.json({ error: "Link inválido." }, { status: 400 });
      const context = await resolvePortalContext(entities, token);
      if (!context?.share) return Response.json({ error: "Este link não está mais disponível." }, { status: 404 });
      const { share, empresaId } = context;
      const cycle = selectedPortalCycle(context, body);
      if (!cycle || cycle.arquivado === true || String(cycle.empresa_id || "") !== empresaId) {
        return Response.json({ error: "Este acompanhamento não está disponível." }, { status: 404 });
      }

      const access = await requirePortalSession(entities, body, share, cycle);
      if (!access.ok) return access.response;

      const document = await latestIssuedContractDocument(entities, empresaId, cycle);
      if (!document) {
        return Response.json({ error: "O contrato emitido ainda não está disponível para este ciclo.", code: "PORTAL_CONTRACT_NOT_AVAILABLE" }, { status: 404 });
      }
      const existingAcceptance = await activeContractAcceptance(entities, empresaId, safeText(document.id, 120));

      if (operation === "public_contract_document") {
        // O nome sugerido vem do cadastro autenticado. Não altera o snapshot
        // assinado/emitido, o hash do documento ou a identidade da contratante.
        const ownerId = safeText(context.clientId || share.client_id || cycle.cliente_id, 120);
        const currentClient = await entities.Cliente.get(ownerId).catch(() => null);
        const verifiedClient = currentClient && safeText(currentClient.id, 120) === ownerId
          && safeText(currentClient.empresa_id, 120) === empresaId && currentClient.arquivado !== true
          && safeText(document.cliente_id, 120) === ownerId ? currentClient : null;
        return Response.json({
          contract: publicContractDocument(document, existingAcceptance),
          suggestedSignerName: suggestedContractSigner(verifiedClient, document.contratante_snapshot || {}),
          term: CONTRACT_ACCEPTANCE_TERM,
        }, {
          headers: { "cache-control": "private, max-age=15", "x-content-type-options": "nosniff" },
        });
      }

      if (existingAcceptance) {
        return Response.json({
          ok: true,
          idempotent: true,
          contract: publicContractSummary(document, existingAcceptance),
          acceptance: publicAcceptance(existingAcceptance),
        }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
      }

      const signerName = safeText(body?.signerName, 240);
      const pin = safeText(body?.pin, 10);
      const confirmed = body?.confirmed === true;
      if (signerName.length < 3) {
        return Response.json({ error: "Informe o nome completo de quem está aceitando o contrato.", code: "PORTAL_CONTRACT_SIGNER_REQUIRED" }, { status: 400 });
      }
      if (!confirmed) {
        return Response.json({ error: "Confirme que leu e concorda com o contrato antes de continuar.", code: "PORTAL_CONTRACT_CONFIRMATION_REQUIRED" }, { status: 400 });
      }
      if (!validPortalPin(pin)) {
        return Response.json({ error: "Digite novamente os 4 números do PIN para confirmar o aceite.", code: "PORTAL_PIN_INVALID_FORMAT" }, { status: 400 });
      }

      const credential = access.credential;
      const clientId = safeText(cycle.cliente_id, 120);
      const lockedUntil = Date.parse(safeText(credential?.locked_until, 80));
      if (Number.isFinite(lockedUntil) && lockedUntil > Date.now()) {
        return Response.json({ error: "Muitas tentativas. Aguarde alguns minutos e tente novamente.", code: "PORTAL_PIN_LOCKED" }, { status: 429 });
      }
      const secret = portalPinSecret();
      if (!secret) {
        return Response.json({ error: "A segurança do Portal do Cliente não está configurada.", code: "PORTAL_PIN_SECURITY_NOT_CONFIGURED" }, { status: 503 });
      }
      const matches = await verifyPortalPin(pin, clientId, credential.pin_hash, secret);
      if (!matches) {
        const attempts = Math.max(0, Number(credential.failed_attempts || 0)) + 1;
        const lock = attempts >= 5 ? new Date(Date.now() + 10 * 60_000).toISOString() : "";
        await entities.ClientPortalCredential.update(credential.id, {
          failed_attempts: attempts >= 5 ? 0 : attempts,
          last_failed_at: new Date().toISOString(),
          locked_until: lock,
        });
        return Response.json({
          error: attempts >= 5 ? "Muitas tentativas. Aguarde 10 minutos." : "PIN incorreto.",
          code: attempts >= 5 ? "PORTAL_PIN_LOCKED" : "PORTAL_PIN_INCORRECT",
          attemptsRemaining: Math.max(0, 5 - attempts),
        }, { status: attempts >= 5 ? 429 : 401 });
      }
      await entities.ClientPortalCredential.update(credential.id, { failed_attempts: 0, last_failed_at: "", locked_until: "" });

      const acceptedAfterPin = await activeContractAcceptance(entities, empresaId, safeText(document.id, 120));
      if (acceptedAfterPin) {
        return Response.json({
          ok: true,
          idempotent: true,
          contract: publicContractSummary(document, acceptedAfterPin),
          acceptance: publicAcceptance(acceptedAfterPin),
        }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
      }

      const acceptedAt = new Date().toISOString();
      const session = safeText(body?.session, 2000);
      const forwardedIp = safeText(
        request.headers.get("cf-connecting-ip")
          || request.headers.get("x-forwarded-for")?.split(",")[0]
          || request.headers.get("x-real-ip")
          || "",
        120,
      );
      const userAgent = safeText(request.headers.get("user-agent"), 500);
      const signerDocument = safeText(document?.contratante_snapshot?.cpf_cnpj, 80);
      const signerEmail = safeText(document?.contratante_snapshot?.email, 240);
      const portalTokenHash = await hmacSha256Hex(secret, token);
      const sessionHash = await hmacSha256Hex(secret, session);
      const ipHash = forwardedIp ? await hmacSha256Hex(secret, forwardedIp) : "";
      const evidencePayload = {
        empresa_id: empresaId,
        contrato_id: safeText(document.contrato_id, 120),
        contrato_documento_id: safeText(document.id, 120),
        cliente_id: clientId,
        ...portalScopeReference(cycle),
        numero_contrato: safeText(document.numero_contrato, 180),
        document_version: safeText(document.document_version, 180),
        document_hash: safeText(document.document_hash, 120),
        signatario_nome: signerName,
        signatario_documento: signerDocument,
        aceito_em: acceptedAt,
        auth_method: "portal_pin_v1",
        portal_token_hash: portalTokenHash,
        session_hash: sessionHash,
        ip_hash: ipHash,
        termo_aceite: CONTRACT_ACCEPTANCE_TERM,
      };
      const evidenceHash = await hmacSha256Hex(secret, JSON.stringify(evidencePayload));
      const acceptance = await entities.ContratoAceiteEletronico.create({
        ...evidencePayload,
        cycle_share_id: safeText(share.id, 120),
        signatario_email: signerEmail,
        status: "aceito",
        tipo_aceite: "portal_pin",
        user_agent: userAgent,
        evidence_hash: evidenceHash,
        created_at: acceptedAt,
      });

      await entities.EventoSistema.create({
        empresa_id: empresaId,
        entidade: "ContratoAceiteEletronico",
        registro_id: safeText(acceptance?.id, 120),
        acao: "create",
        dados_anteriores: "{}",
        dados_posteriores: JSON.stringify({
          contrato_documento_id: safeText(document.id, 120),
          contrato_id: safeText(document.contrato_id, 120),
          cliente_id: clientId,
          ...portalScopeReference(cycle),
          numero_contrato: safeText(document.numero_contrato, 180),
          item_title: safeText(document.nome_contrato || document.numero_contrato || "Contrato", 240),
          document_hash: safeText(document.document_hash, 120),
          signatario_nome: signerName,
          aceito_em: acceptedAt,
          auth_method: "portal_pin_v1",
          evidence_hash: evidenceHash,
        }),
        usuario_id: "portal_cliente",
        origem: "funcao_backend",
        comando: "client_portal_accept_contract",
        correlation_id: crypto.randomUUID(),
        causation_id: "",
        status_processamento: "nao_aplicavel",
        processado_pelo_agente: false,
        erro_processamento: "",
        data_evento: acceptedAt,
      }).catch(() => undefined);

      return Response.json({
        ok: true,
        contract: publicContractSummary(document, acceptance),
        acceptance: publicAcceptance(acceptance),
      }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }

    if (["client_approve_script", "client_request_script_changes"].includes(operation)) {
      const token = safeText(body?.token, 200);
      const scriptId = safeText(body?.scriptId, 120);
      if (!token || !scriptId) return Response.json({ error: "Link ou roteiro inválido." }, { status: 400 });
      const context = await resolvePortalActionContext(entities, token, safeText(body?.cycleId, 120));
      if (!context?.share) return Response.json({ error: "Este link não está mais disponível." }, { status: 404 });
      const { share, empresaId, cycle } = context;
      const cycleId = safeText(cycle?.id, 120);
      const generation = await entities.RoteiroGeracao.get(scriptId).catch(() => null);
      if (!cycle || cycle.arquivado === true || String(cycle.empresa_id || "") !== empresaId) {
        return Response.json({ error: "Este acompanhamento não está disponível." }, { status: 404 });
      }
      const access = await requirePortalSession(entities, body, share, cycle);
      if (!access.ok) return access.response;
      if (cycle.portal_kind === "project" || !portalScopeRecord(generation, cycle) || !scriptClientPdfUrl(generation)) {
        return Response.json({ error: "Roteiro não encontrado neste ciclo." }, { status: 404 });
      }

      const timestamp = new Date().toISOString();
      const currentStatus = scriptApprovalStatus(generation.aprovacao_cliente_status);
      let scriptTask: any = null;

      if (operation === "client_approve_script") {
        const alreadyApproved = currentStatus === "aprovado";
        if (!alreadyApproved && currentStatus === "ajuste_solicitado") {
          return Response.json({ error: "Aguarde a nova versão do roteiro antes de aprovar." }, { status: 409 });
        }
        if (!alreadyApproved) {
          await entities.RoteiroGeracao.update(scriptId, {
            aprovacao_cliente_status: "aprovado",
            aprovacao_cliente_em: timestamp,
            aprovacao_cliente_atualizado_em: timestamp,
          });
        }

        const [allRows, taskRows, pieceRows] = await Promise.all([
          entities.RoteiroGeracao.filter({ ciclo_mensal_id: cycleId, empresa_id: empresaId }, "-gerado_em", 200),
          entities.Tarefa.filter({ ciclo_mensal_id: cycleId, empresa_id: empresaId }, "-created_date", 100),
          entities.PecaConteudo?.filter
            ? entities.PecaConteudo.filter({ ciclo_mensal_id: cycleId, empresa_id: empresaId }, "ordem_da_peca", 200).catch(() => [])
            : Promise.resolve([]),
        ]);
        scriptTask = (Array.isArray(taskRows) ? taskRows : []).find((task: any) =>
          task?.arquivado !== true
          && String(task?.tipo || "") === "roteiro"
          && !String(task?.peca_conteudo_id || "").trim(),
        ) || null;
        const clientScripts = (Array.isArray(allRows) ? allRows : []).filter((item: any) =>
          Boolean(scriptClientPdfUrl(item))
          && (!item.cliente_id || String(item.cliente_id) === String(cycle.cliente_id || "")));
        const generationIsApproved = (item: any) => (
          (String(item.id) === scriptId || scriptApprovalStatus(item.aprovacao_cliente_status) === "aprovado")
          && !(String(item.id) !== scriptId && item.ultima_revisao_em && item.aprovacao_cliente_em
            && new Date(item.ultima_revisao_em) > new Date(item.aprovacao_cliente_em))
        );
        const allApproved = clientScripts.length > 0 && clientScripts.every(generationIsApproved);
        const approvedQuantity = clientScripts
          .filter(generationIsApproved)
          .reduce((total: number, item: any) => total + positiveInteger(item?.quantidade_roteiros), 0);
        const expectedQuantity = expectedRoteiroQuantity(scriptTask, Array.isArray(pieceRows) ? pieceRows : []);
        const targetReached = expectedQuantity > 0 ? approvedQuantity >= expectedQuantity : allApproved;

        if (allApproved && targetReached && scriptTask?.id && (scriptTask.status !== "concluida" || scriptTask.concluida !== true)) {
          // Só encerra a etapa quando a meta planejada do ciclo foi realmente atingida.
          scriptTask = await entities.Tarefa.update(scriptTask.id, {
            concluida: true,
            status: "concluida",
            data_conclusao: timestamp.slice(0, 10),
          });
        } else if (scriptTask?.id && !targetReached && (scriptTask.status === "concluida" || scriptTask.concluida === true)) {
          // Compatibilidade com ciclos antigos que concluíam a tarefa após a primeira leva.
          scriptTask = await entities.Tarefa.update(scriptTask.id, {
            concluida: false,
            status: "em_andamento",
            data_conclusao: "",
          });
        }

        // Se a gravação já começou, uma aprovação tardia do cliente deve
        // preencher automaticamente os campos vazios dos entregáveis,
        // sem exigir cliques ou alteração de status das tarefas.
        let piecesSynced = 0;
        let piecesPendingRevision = 0;
        let piecesSyncWarning = "";
        if (allApproved) {
          const recordingTask = (Array.isArray(taskRows) ? taskRows : []).find((task: any) =>
            task.arquivado !== true && isRecordingHandoffTask(task)
            && ["em_andamento", "concluida"].includes(String(task.status || "")));
          if (recordingTask) {
            try {
              const sync = await ensureCycleDeliverablesOnServer({
                entities, task: recordingTask, empresaId,
              });
              piecesSynced = Number(sync.updated || 0) + sync.created.length;
            } catch {
              // A aprovação já foi confirmada. Falha auxiliar nunca desfaz o aceite.
            }
          }
          // Somente o aceite no Portal aplica a revisao seletiva.
          // Um Reel ja entregue/manual ganha aviso, sem perder seus dados.
          try {
            const selective = await syncSelectiveApprovedRoteiros({
              entities, empresaId, cycleId, clientId: String(cycle.cliente_id || ""),
              generation: { ...generation, aprovacao_cliente_status: "aprovado", aprovacao_cliente_em: generation.aprovacao_cliente_em || timestamp },
            });
            piecesSynced += selective.updated;
            piecesPendingRevision = selective.pending;
            piecesSyncWarning = selective.warning;
          } catch {
            piecesSyncWarning = "Sincronização seletiva pendente; a aprovação do cliente foi mantida.";
          }
        }

        if (!alreadyApproved) await entities.EventoSistema.create({
          empresa_id: empresaId,
          entidade: "RoteiroGeracao",
          registro_id: scriptId,
          acao: "update",
          dados_anteriores: JSON.stringify({ aprovacao_cliente_status: currentStatus }),
          dados_posteriores: JSON.stringify({
            aprovacao_cliente_status: "aprovado",
            origem: "portal_cliente",
            cliente_id: safeText(generation.cliente_id || cycle.cliente_id, 120),
            ciclo_mensal_id: cycleId,
            item_title: safeText((Array.isArray(generation.titulos) && generation.titulos.length ? generation.titulos.join(" · ") : "Roteiros"), 240),
          }),
          usuario_id: "portal_cliente",
          origem: "automacao",
          comando: "client_portal_approve_script",
          correlation_id: crypto.randomUUID(),
          causation_id: "",
          status_processamento: "nao_aplicavel",
          processado_pelo_agente: false,
          erro_processamento: "",
          data_evento: timestamp,
        }).catch(() => undefined);
        return Response.json({ ok: true, status: "aprovado", allApproved, idempotent: alreadyApproved,
          approvedQuantity, expectedQuantity, targetReached,
          piecesSynced, piecesPendingRevision, piecesSyncWarning,
          taskSynced: Boolean(allApproved && targetReached && scriptTask?.id && scriptTask.status === "concluida" && scriptTask.concluida === true) });
      }

      const comment = safeText(body?.comment, 2000);
      if (comment.length < 3) return Response.json({ error: "Descreva o ajuste que precisa ser feito." }, { status: 400 });
      if (currentStatus !== "aguardando_cliente") {
        return Response.json({ error: currentStatus === "ajuste_solicitado" ? "Este ajuste já foi enviado. Aguarde uma nova versão." : "Este roteiro já foi aprovado." }, { status: 409 });
      }
      const previousComment = safeText(generation.aprovacao_cliente_comentario, 5000);
      const combinedComment = [previousComment, `[${timestamp.slice(0, 16).replace("T", " ")}] ${comment}`].filter(Boolean).join("\n").slice(-5000);
      await entities.RoteiroGeracao.update(scriptId, {
        aprovacao_cliente_status: "ajuste_solicitado",
        aprovacao_cliente_comentario: combinedComment,
        ajuste_cliente_solicitado_em: timestamp,
        aprovacao_cliente_atualizado_em: timestamp,
        aprovacao_cliente_em: "",
      });

      const taskRows = await entities.Tarefa.filter({ ciclo_mensal_id: cycleId, empresa_id: empresaId }, "-created_date", 100).catch(() => []);
      scriptTask = (Array.isArray(taskRows) ? taskRows : []).find((task: any) =>
        task?.arquivado !== true
        && String(task?.tipo || "") === "roteiro"
        && !String(task?.peca_conteudo_id || "").trim(),
      ) || null;

      const taskNote = `[Portal Cliente ${timestamp.slice(0, 16).replace("T", " ")}] Ajuste de roteiro: ${comment}`;
      if (scriptTask?.id) {
        const previousDescription = safeText(scriptTask.descricao, 5000);
        scriptTask = await entities.Tarefa.update(scriptTask.id, {
          concluida: false,
          status: "em_andamento",
          data_conclusao: "",
          prioridade: "alta",
          descricao: [previousDescription, taskNote].filter(Boolean).join("\n").slice(-5000),
        }).catch(() => scriptTask);
      } else {
        const owner = safeText(cycle.responsavel_id, 120);
        scriptTask = await entities.Tarefa.create({
          empresa_id: empresaId,
          titulo: "Roteiros",
          ciclo_mensal_id: cycleId,
          cliente_id: safeText(cycle.cliente_id, 120),
          concluida: false,
          prazo: safeText(cycle.prazo_do_mes, 30),
          prioridade: "alta",
          responsavel_id: owner,
          responsaveis_ids: owner ? [owner] : [],
          status: "em_andamento",
          tipo: "roteiro",
          descricao: taskNote,
          arquivado: false,
        }).catch(() => null);
      }

      await entities.EventoSistema.create({
        empresa_id: empresaId,
        entidade: "RoteiroGeracao",
        registro_id: scriptId,
        acao: "update",
        dados_anteriores: JSON.stringify({ aprovacao_cliente_status: currentStatus }),
        dados_posteriores: JSON.stringify({
          aprovacao_cliente_status: "ajuste_solicitado",
          origem: "portal_cliente",
          cliente_id: safeText(generation.cliente_id || cycle.cliente_id, 120),
          ciclo_mensal_id: cycleId,
          item_title: safeText((Array.isArray(generation.titulos) && generation.titulos.length ? generation.titulos.join(" · ") : "Roteiros"), 240),
          comentario: comment,
        }),
        usuario_id: "portal_cliente",
        origem: "automacao",
        comando: "client_portal_request_script_changes",
        correlation_id: crypto.randomUUID(),
        causation_id: "",
        status_processamento: "nao_aplicavel",
        processado_pelo_agente: false,
        erro_processamento: "",
        data_evento: timestamp,
      }).catch(() => undefined);
      return Response.json({ ok: true, status: "ajuste_solicitado", taskId: scriptTask?.id || "" });
    }

    if (["client_approve", "client_request_changes"].includes(operation)) {
      const token = safeText(body?.token, 200);
      const pieceId = safeText(body?.pieceId, 120);
      if (!token || !pieceId) return Response.json({ error: "Link ou entregável inválido." }, { status: 400 });
      const context = await resolvePortalActionContext(entities, token, safeText(body?.cycleId, 120));
      if (!context?.share) return Response.json({ error: "Este link não está mais disponível." }, { status: 404 });
      const { share, empresaId, cycle } = context;
      const cycleId = safeText(cycle?.id, 120);
      const piece = await entities.PecaConteudo.get(pieceId).catch(() => null);
      if (!cycle || cycle.arquivado === true || String(cycle.empresa_id || "") !== empresaId) {
        return Response.json({ error: "Este acompanhamento não está disponível." }, { status: 404 });
      }
      const access = await requirePortalSession(entities, body, share, cycle);
      if (!access.ok) return access.response;
      if (!portalScopeRecord(piece, cycle) || piece.arquivado === true) {
        return Response.json({ error: "Entregável não encontrado neste ciclo." }, { status: 404 });
      }

      const currentStatus = pieceWorkflowStatus(piece.status_da_peca);
      const timestamp = new Date().toISOString();
      if (operation === "client_approve") {
        if (["aprovado", "publicado"].includes(currentStatus)) {
          return Response.json({ ok: true, status: currentStatus, idempotent: true });
        }
        if (currentStatus !== "aguardando_aprovacao") {
          return Response.json({ error: "Este entregável ainda não está aguardando sua aprovação." }, { status: 409 });
        }
        const updated = await entities.PecaConteudo.update(pieceId, {
          status_da_peca: "aprovado",
          publicado: false,
          status_source: "manual",
          status_override_ativo: false,
          status_override_por: "",
          status_override_em: "",
        });
        await entities.EventoSistema.create({
          empresa_id: empresaId,
          entidade: "PecaConteudo",
          registro_id: pieceId,
          acao: "update",
          dados_anteriores: JSON.stringify({ status_da_peca: currentStatus }),
          dados_posteriores: JSON.stringify({
            status_da_peca: "aprovado",
            origem: "portal_cliente",
            cliente_id: safeText(piece.cliente_id || cycle.cliente_id, 120),
            ...portalScopeReference(cycle),
            item_title: safeText(piece.tema_titulo || piece.nome_peca || "Entregável", 240),
          }),
          usuario_id: "portal_cliente",
          origem: "automacao",
          comando: "client_portal_approve_deliverable",
          correlation_id: crypto.randomUUID(),
          causation_id: "",
          status_processamento: "nao_aplicavel",
          processado_pelo_agente: false,
          erro_processamento: "",
          data_evento: timestamp,
        }).catch(() => undefined);
        return Response.json({ ok: true, status: pieceWorkflowStatus(updated.status_da_peca) });
      }

      const comment = safeText(body?.comment, 2000);
      if (comment.length < 3) return Response.json({ error: "Descreva o ajuste que precisa ser feito." }, { status: 400 });
      if (currentStatus !== "aguardando_aprovacao") {
        return Response.json({ error: "A solicitação de ajuste só está disponível enquanto o entregável aguarda aprovação." }, { status: 409 });
      }
      const previousComment = safeText(piece.comentario_cliente, 5000);
      const combinedComment = [previousComment, `[${timestamp.slice(0, 16).replace("T", " ")}] ${comment}`].filter(Boolean).join("\n").slice(-5000);
      const updated = await entities.PecaConteudo.update(pieceId, {
        status_da_peca: "producao",
        publicado: false,
        comentario_cliente: combinedComment,
        status_source: "manual",
        status_override_ativo: true,
        status_override_por: "portal_cliente",
        status_override_em: timestamp,
      });
      const relatedTasks = await entities.Tarefa.filter({ peca_conteudo_id: pieceId, empresa_id: empresaId }, "-created_date", 100).catch(() => []);
      const existingAdjustment = (Array.isArray(relatedTasks) ? relatedTasks : []).find((task: any) => portalScopeRecord(task, cycle) && task.arquivado !== true && task.tipo === "revisao" && !["concluida", "cancelada"].includes(String(task.status || "")));
      let taskCreated = false;
      const adjustmentOwner = safeText(piece.responsavel_id || cycle.responsavel_id, 120);
      if (!existingAdjustment) {
        await entities.Tarefa.create({
          empresa_id: empresaId,
          titulo: `Ajustar ${safeText(piece.tema_titulo || piece.nome_peca || "entregável", 180)}`,
          ...portalScopeReference(cycle),
          cliente_id: safeText(piece.cliente_id || cycle.cliente_id, 120),
          peca_conteudo_id: pieceId,
          concluida: false,
          prazo: safeText(piece.prazo || cycle.prazo_do_mes, 30),
          prioridade: "alta",
          responsavel_id: adjustmentOwner,
          responsaveis_ids: adjustmentOwner ? [adjustmentOwner] : [],
          status: "pendente",
          tipo: "revisao",
          descricao: `Ajuste solicitado pelo cliente no Portal: ${comment}`,
          arquivado: false,
        });
        taskCreated = true;
      }
      await entities.EventoSistema.create({
        empresa_id: empresaId,
        entidade: "PecaConteudo",
        registro_id: pieceId,
        acao: "update",
        dados_anteriores: JSON.stringify({ status_da_peca: currentStatus }),
        dados_posteriores: JSON.stringify({
          status_da_peca: "producao",
          ajuste_solicitado: true,
          cliente_id: safeText(piece.cliente_id || cycle.cliente_id, 120),
          ...portalScopeReference(cycle),
          item_title: safeText(piece.tema_titulo || piece.nome_peca || "Entregável", 240),
          comentario_cliente: comment,
        }),
        usuario_id: "portal_cliente",
        origem: "automacao",
        comando: "client_portal_request_changes",
        correlation_id: crypto.randomUUID(),
        causation_id: "",
        status_processamento: "nao_aplicavel",
        processado_pelo_agente: false,
        erro_processamento: "",
        data_evento: timestamp,
      }).catch(() => undefined);
      return Response.json({ ok: true, status: pieceWorkflowStatus(updated.status_da_peca), taskCreated });
    }

    if (operation === "public_files") {
      const token = safeText(body?.token, 200);
      if (!token) return Response.json({ error: "Link inválido." }, { status: 400 });
      const context = await resolvePortalContext(entities, token);
      if (!context?.share) return Response.json({ error: "Este link não está mais disponível." }, { status: 404 });
      const { share, empresaId } = context;
      const cycle = selectedPortalCycle(context, body);
      if (!cycle || String(cycle.empresa_id || "") !== empresaId) return Response.json({ error: "Este acompanhamento não está disponível." }, { status: 404 });
      const access = await requirePortalSession(entities, body, share, cycle);
      if (!access.ok) return access.response;

      const projectMedia = cycle.portal_kind === "project" ? await projectPortalMedia(base44, empresaId, cycle, false) : null;
      const folderId = projectMedia ? projectMedia.deliverablesId : cycle.driveEntregaveisFolderId;
      const files = await listDeliverableFiles(base44, empresaId, folderId);
      return Response.json({
        files,
        folderUrl: driveUrl(folderId),
      }, {
        headers: { "cache-control": "private, max-age=15", "x-content-type-options": "nosniff" },
      });
    }

    if (["portal_notifications", "portal_mark_notification_read", "portal_mark_all_notifications_read"].includes(operation)) {
      const token = safeText(body?.token, 200);
      if (!token) return Response.json({ error: "Link inválido." }, { status: 400 });
      const context = await resolvePortalContext(entities, token);
      if (!context?.share) return Response.json({ error: "Este link não está mais disponível." }, { status: 404 });
      const { share, empresaId, clientId } = context;
      const cycle = selectedPortalCycle(context, body);
      if (!cycle || String(cycle.empresa_id || "") !== empresaId) return Response.json({ error: "Este acompanhamento não está disponível." }, { status: 404 });
      const access = await requirePortalSession(entities, body, share, cycle);
      if (!access.ok) return access.response;
      const portalUserId = `portal:${clientId}`;

      if (operation === "portal_mark_notification_read") {
        const key = safeText(body?.key, 500);
        if (!key) return Response.json({ error: "Notificação inválida." }, { status: 400 });
        const existing = await entities.NotificacaoLeitura.filter({ empresa_id: empresaId, usuario_id: portalUserId, chave: key }, "-lida_em", 2).catch(() => []);
        if (!(Array.isArray(existing) && existing.length)) {
          await entities.NotificacaoLeitura.create({ empresa_id: empresaId, usuario_id: portalUserId, chave: key, lida_em: new Date().toISOString() });
        }
        return Response.json({ ok: true });
      }

      if (operation === "portal_mark_all_notifications_read") {
        const keys = Array.isArray(body?.keys) ? body.keys.map((value: unknown) => safeText(value, 500)).filter(Boolean).slice(0, 100) : [];
        const existing = await entities.NotificacaoLeitura.filter({ empresa_id: empresaId, usuario_id: portalUserId }, "-lida_em", 500).catch(() => []);
        const known = new Set((Array.isArray(existing) ? existing : []).map((item: any) => safeText(item.chave, 500)));
        const timestamp = new Date().toISOString();
        for (const key of keys) {
          if (!known.has(key)) await entities.NotificacaoLeitura.create({ empresa_id: empresaId, usuario_id: portalUserId, chave: key, lida_em: timestamp });
        }
        return Response.json({ ok: true });
      }

      const [pieces, scripts, agendaRows, financialRows, reads] = await Promise.all([
        entities.PecaConteudo.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "ordem_da_peca", 500).catch(() => []),
        cycle.portal_kind === "project" ? Promise.resolve([]) : entities.RoteiroGeracao.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "-gerado_em", 200).catch(() => []),
        entities.Agenda.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "data", 500).catch(() => []),
        cycle.contrato_id
          ? entities.Financeiro.filter({ contrato_id: String(cycle.contrato_id), empresa_id: empresaId }, "data_vencimento", 500).catch(() => [])
          : entities.Financeiro.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "data_vencimento", 500).catch(() => []),
        entities.NotificacaoLeitura.filter({ empresa_id: empresaId, usuario_id: portalUserId }, "-lida_em", 500).catch(() => []),
      ]);

      const now = new Date();
      const portalClient = await entities.Cliente.get(clientId).catch(() => null);
      const portalCompanyName = safeText(portalClient?.nome_fantasia || portalClient?.nome || portalClient?.razao_social, 180);
      const items: any[] = [];
      const activePieces = (Array.isArray(pieces) ? pieces : []).filter((item: any) => portalScopeRecord(item, cycle) && item.arquivado !== true && item.status_da_peca !== "cancelado");
      const activeScripts = (Array.isArray(scripts) ? scripts : []).filter((item: any) => portalScopeRecord(item, cycle) && Boolean(scriptClientPdfUrl(item)));

      for (const script of activeScripts) {
        if (scriptApprovalStatus(script.aprovacao_cliente_status) !== "aguardando_cliente") continue;
        const titles = Array.isArray(script.titulos)
          ? script.titulos.map((value: unknown) => safeText(value, 180)).filter(Boolean).slice(0, 12)
          : [];
        items.push({
          key: `portal:script:${script.id}:${safeText(script.aprovacao_cliente_atualizado_em || script.drive_cliente_pdf_saved_at || script.gerado_em, 80)}`,
          type: "roteiro",
          title: "Roteiro disponível para aprovação",
          message: [
            "Roteiros:",
            ...(titles.length ? titles.map((title: string) => `• ${title}`) : ["• Roteiros do período"]),
            "Status: aguardando aprovação",
          ].join("\n"),
          createdAt: safeText(script.aprovacao_cliente_atualizado_em || script.drive_cliente_pdf_saved_at || script.gerado_em, 80),
          target: "scripts",
          priority: "alta",
        });
      }

      for (const piece of activePieces) {
        const status = pieceWorkflowStatus(piece.status_da_peca);
        const label = safeText(piece.tema_titulo || piece.nome_peca || "Entregável", 220);
        if (status === "aguardando_aprovacao") {
          const directFileUrl = safeDriveFileUrl(piece.link_do_arquivo);
          const video = isVideoDeliverable(piece);
          items.push({
            key: `portal:piece:approval:${piece.id}:${safeText(piece.status_recalculado_em || piece.status_override_em || piece.updated_date || piece.created_date, 80)}`,
            type: "entregavel",
            title: directFileUrl ? (video ? "Novo vídeo disponível" : "Novo arquivo disponível") : "Entregável disponível para aprovação",
            message: directFileUrl ? `${label} · ${video ? "Toque para assistir no Google Drive" : "Toque para abrir no Google Drive"}` : label,
            createdAt: safeText(piece.status_recalculado_em || piece.status_override_em || piece.updated_date || piece.created_date, 80),
            target: directFileUrl ? "drive" : "deliverables",
            url: directFileUrl,
            priority: "alta",
          });
        } else if (status === "publicado" && piece.data_publicacao_real && String(piece.data_publicacao_real) >= new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10)) {
          items.push({
            key: `portal:piece:published:${piece.id}:${piece.data_publicacao_real}`,
            type: "publicacao",
            title: "Conteúdo publicado",
            message: label,
            createdAt: safeText(piece.updated_date || `${piece.data_publicacao_real}T12:00:00.000Z`, 80),
            target: "deliverables",
            priority: "normal",
          });
        }
      }

      for (const item of (Array.isArray(agendaRows) ? agendaRows : [])) {
        if (!portalScopeRecord(item, cycle) || item.arquivado === true || ["realizado", "cancelado"].includes(String(item.status || "")) || !item.data) continue;
        const date = String(item.data);
        const time = safeText(item.hora_inicio, 20);
        const label = item.tipo === "gravacao" ? "Gravação" : item.tipo === "publicacao" ? "Publicação" : item.tipo === "reuniao" ? "Reunião" : "Compromisso";
        const target = new Date(`${date}T${time || "23:59"}:00-03:00`);
        const diffDays = Math.ceil((target.getTime() - now.getTime()) / 86400000);
        if (diffDays < 0 || diffDays > 30) continue;

        items.push({
          key: `portal:agenda:${item.id}:schedule:${date}:${time || "sem-hora"}`,
          type: item.tipo === "gravacao" ? "agenda_gravacao" : "agenda",
          title: item.tipo === "gravacao" ? "Nova gravação agendada" : `${label} agendada`,
          message: [
            portalCompanyName ? `Empresa: ${portalCompanyName}` : "",
            `Data: ${formatDateShort(date)}${time ? ` às ${time}` : ""}`,
          ].filter(Boolean).join("\n"),
          createdAt: safeText(item.updated_date || item.created_date, 80) || now.toISOString(),
          target: "agenda",
          priority: item.tipo === "gravacao" && diffDays <= 1 ? "alta" : "normal",
        });

        const recordingReminder = portalNotificationRecordingStage(item, now);
        if (recordingReminder) {
          items.push({
            key: `portal:recording:${item.id}:${date}:${time}:${recordingReminder.key}`,
            type: "agenda_gravacao",
            title: recordingReminder.title,
            message: [
              portalCompanyName ? `Empresa: ${portalCompanyName}` : "",
              `Data: ${formatDateShort(date)} às ${time}`,
            ].filter(Boolean).join("\n"),
            createdAt: now.toISOString(),
            target: "agenda",
            priority: recordingReminder.priority,
          });
        }
      }

      for (const item of (Array.isArray(financialRows) ? financialRows : [])) {
        if (String(item.empresa_id || "") !== empresaId || (item.cliente_id && String(item.cliente_id) !== clientId) || (cycle.contrato_id && String(item.contrato_id || "") !== String(cycle.contrato_id)) || item.arquivado === true || String(item.natureza || "") !== "conta_receber" || ["pago", "cancelado"].includes(String(item.status_pagamento || ""))) continue;
        const due = safeText(item.data_vencimento, 20);
        if (!due) continue;
        const reminder = portalNotificationFinanceStage(due, now);
        if (!reminder) continue;
        items.push({
          key: `portal:finance:${item.id}:${due}:${reminder.key}`,
          type: "financeiro",
          title: reminder.title,
          message: `${safeText(item.registro_financeiro || item.descricao || "Cobrança", 220)} · vencimento ${due} · ${reminder.daysLate} ${reminder.daysLate === 1 ? "dia" : "dias"} em atraso`,
          createdAt: now.toISOString(),
          target: "finance",
          priority: "alta",
        });
      }

      const contractDocument = await latestIssuedContractDocument(entities, empresaId, cycle);
      if (contractDocument) {
        const acceptance = await activeContractAcceptance(entities, empresaId, safeText(contractDocument.id, 120));
        if (!acceptance) {
          items.push({
            key: `portal:contract:${contractDocument.id}:${safeText(contractDocument.document_version, 120)}`,
            type: "contrato",
            title: "Contrato disponível para aceite",
            message: safeText(contractDocument.nome_contrato || contractDocument.numero_contrato || "Contrato", 220),
            createdAt: safeText(contractDocument.generated_at, 80),
            target: "contract",
            priority: "alta",
          });
        }
      }

      const readKeys = new Set((Array.isArray(reads) ? reads : []).map((item: any) => safeText(item.chave, 500)));
      const visible = items
        .filter((item, index, all) => all.findIndex((candidate) => candidate.key === item.key) === index)
        .map((item) => ({ ...item, read: readKeys.has(item.key) }))
        .sort((a, b) => {
          const priority = { alta: 2, normal: 1 };
          const diff = (priority[b.priority as keyof typeof priority] || 0) - (priority[a.priority as keyof typeof priority] || 0);
          return diff || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
        })
        .slice(0, 40);
      return Response.json({ items: visible, unreadCount: visible.filter((item) => !item.read).length });
    }

    if (operation === "public_view") {
      const token = safeText(body?.token, 200);
      if (!token) return Response.json({ error: "Link inválido." }, { status: 400 });
      const context = await resolvePortalContext(entities, token);
      if (!context?.share) return Response.json({ error: "Este link não está mais disponível." }, { status: 404 });
      const { share, empresaId, cycles } = context;
      const cycle = selectedPortalCycle(context, body);
      if (!cycle || String(cycle.empresa_id || "") !== empresaId) return Response.json({ error: "Este acompanhamento não está disponível." }, { status: 404 });
      const access = await requirePortalSession(entities, body, share, cycle);
      if (!access.ok) return access.response;
      const [client, contract, product, companyRows, company, tasks, pieces, agendaRows, financialRows, clientFinancialRows, roteiroRows] = await Promise.all([
        entities.Cliente.get(String(cycle.cliente_id || "")).catch(() => null),
        cycle.contrato_id ? entities.Contrato.get(String(cycle.contrato_id)).catch(() => null) : Promise.resolve(null),
        cycle.produto_id ? entities.Catalogo.get(String(cycle.produto_id)).catch(() => null) : Promise.resolve(null),
        entities.AppConfig.filter({ config_key: "next_legal_contracting_party", empresa_id: empresaId }, "-updated_date", 2).catch(() => []),
        entities.Empresa.get(empresaId).catch(() => null),
        entities.Tarefa.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "ordem", 500),
        entities.PecaConteudo.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "ordem_da_peca", 500),
        entities.Agenda.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "data", 500),
        cycle.contrato_id
          ? entities.Financeiro.filter({ contrato_id: String(cycle.contrato_id), empresa_id: empresaId }, "data_vencimento", 500)
          : entities.Financeiro.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "data_vencimento", 500),
        entities.Financeiro.filter({ cliente_id: String(cycle.cliente_id), empresa_id: empresaId }, "data_vencimento", 500),
        cycle.portal_kind === "project" ? Promise.resolve([]) : entities.RoteiroGeracao.filter({ ...portalScopeReference(cycle), empresa_id: empresaId }, "-gerado_em", 200).catch(() => []),
      ]);
      const projectMedia = cycle.portal_kind === "project" ? await projectPortalMedia(base44, empresaId, cycle) : null;
      const deliverablesAccessReady = projectMedia ? Boolean(projectMedia.deliverablesId) : Boolean(cycle.driveEntregaveisFolderId) && await ensurePortalFolderReaderBestEffort(base44, empresaId, cycle.driveEntregaveisFolderId);
      const selectedMediaAccessReady = !projectMedia && String(client?.status || "").toLowerCase() === "ativo"
        && Boolean(cycle.driveProjetosFolderId)
        && await ensurePortalFolderReaderBestEffort(base44, empresaId, cycle.driveProjetosFolderId);

      const companySettings = Array.isArray(companyRows) ? companyRows[0] : null;
      const contractDocument = await latestIssuedContractDocument(entities, empresaId, cycle);
      const contractAcceptance = contractDocument
        ? await activeContractAcceptance(entities, empresaId, safeText(contractDocument.id, 120))
        : null;
      const historicalMode = cycle.arquivado === true;
      const activeTasks = (Array.isArray(tasks) ? tasks : []).filter((item: any) => portalScopeRecord(item, cycle) && (historicalMode || item.arquivado !== true));
      const activePieces = (Array.isArray(pieces) ? pieces : []).filter((item: any) => portalScopeRecord(item, cycle) && (historicalMode || item.arquivado !== true) && item.status_da_peca !== "cancelado");
      const tasksById = new Map(activeTasks.map((item: any) => [String(item.id || ""), item]));
      const agendaItems = (Array.isArray(agendaRows) ? agendaRows : [])
        .filter((item: any) => portalScopeRecord(item, cycle) && (historicalMode || item.arquivado !== true) && safeText(item.data, 30))
        .map((item: any) => {
          const linkedTask = tasksById.get(String(item.tarefa_id || ""));
          const linkedTaskStatus = safeText(linkedTask?.status, 40);
          const itemDate = safeText(item.data, 30);
          const today = new Date().toISOString().slice(0, 10);
          const futureEvent = Boolean(itemDate && itemDate > today);
          const effectiveStatus = linkedTaskStatus === "cancelada"
            ? "cancelado"
            : futureEvent
              ? "agendado"
              : linkedTask?.concluida === true || linkedTaskStatus === "concluida"
                ? "realizado"
                : safeText(item.status, 40);
          return {
            id: safeText(item.id, 120),
            source: "agenda",
            type: safeText(item.tipo || "outro", 40),
            title: safeText(item.titulo, 240),
            date: safeText(item.data, 30),
            startTime: safeText(item.hora_inicio, 20),
            endTime: safeText(item.hora_fim, 20),
            location: safeText(item.local, 500),
            status: effectiveStatus,
            deliverableId: safeText(item.peca_conteudo_id, 120),
          };
        })
        .filter((item: any) => item.status !== "cancelado");
      const scheduledPublicationKeys = new Set(agendaItems
        .filter((item: any) => item.type === "publicacao")
        .map((item: any) => `${item.deliverableId}|${item.date}`));
      const plannedPublications = activePieces
        .filter((item: any) => item.data_publicacao_prevista && item.status_da_peca !== "publicado")
        .filter((item: any) => !scheduledPublicationKeys.has(`${String(item.id || "")}|${String(item.data_publicacao_prevista || "")}`))
        .map((item: any) => ({
          id: `piece-${safeText(item.id, 120)}`,
          source: "deliverable",
          type: "publicacao",
          title: safeText(item.tema_titulo || item.nome_peca || "Publicação", 240),
          date: safeText(item.data_publicacao_prevista, 30),
          startTime: "",
          endTime: "",
          location: "",
          status: "agendado",
          deliverableId: safeText(item.id, 120),
        }));
      const schedule = [...agendaItems, ...plannedPublications]
        .sort((left: any, right: any) => `${left.date} ${left.startTime}`.localeCompare(`${right.date} ${right.startTime}`));
      const publicStages = publicTaskStages(activeTasks);
      const taskDone = publicStages.filter((item: any) => item.done === true).length;
      const pieceDone = activePieces.filter((item: any) => ["aprovado", "publicado"].includes(String(item.status_da_peca || ""))).length;
      const taskPct = publicStages.length ? taskDone / publicStages.length : 1;
      const piecePct = activePieces.length ? pieceDone / activePieces.length : 1;
      const progress = cycle.portal_kind === "project"
        ? (publicStages.length + activePieces.length ? Math.min(cycle.status_do_ciclo === "concluido" ? 100 : 99, Math.round((taskDone + pieceDone) / (publicStages.length + activePieces.length) * 100)) : 0)
        : Math.round(((taskPct + piecePct) / 2) * 100);
      const monthRef = safeText(cycle.mes_referencia, 20);
      // O link público é vinculado a um único cliente/tenant: nunca expor cobranças de outros clientes.
      // Inclui todos os contratos e meses do cliente, preservando registros legados sem cliente_id
      // vinculados ao contrato/ciclo selecionado.
      const allClientCycles = Array.isArray(context.allCycles) ? context.allCycles : cycles;
      const allowedCycleIds = new Set(allClientCycles.map((item: any) => String(item.id || "")));
      allowedCycleIds.add(String(cycle.id || ""));
      const financialRowsForClient = [...(Array.isArray(clientFinancialRows) ? clientFinancialRows : []), ...(Array.isArray(financialRows) ? financialRows : [])]
        .filter((item: any) => String(item.empresa_id || "") === empresaId && (
          String(item.cliente_id || "") === String(cycle.cliente_id || "")
          || (!item.cliente_id && (
            (Boolean(cycle.contrato_id) && String(item.contrato_id || "") === String(cycle.contrato_id))
            || (Boolean(item.ciclo_mensal_id) && allowedCycleIds.has(String(item.ciclo_mensal_id)))
          ))
        ));
      const allFinancial = [...new Map(financialRowsForClient.map((item: any) => [String(item.id || ""), item])).values()]
        .filter((item: any) => cycle.portal_kind !== "project" || (!item.ciclo_mensal_id && String(item.contrato_id || "") === String(cycle.contrato_id) && (!item.projeto_id || String(item.projeto_id) === String(cycle.portal_project_id))))
        .filter((item: any) => item.arquivado !== true && (
          item.status_pagamento !== "cancelado"
          || (historicalMode && item.cancelamento_origem === "arquivamento_ciclo")
        ))
        .map((item: any) => ({
          ...item,
          status_pagamento: historicalMode && item.status_pagamento === "cancelado" && item.cancelamento_origem === "arquivamento_ciclo"
            ? (safeText(item.status_antes_cancelamento, 40) || "pendente")
            : effectiveFinancialStatus(item),
        }));
      const cycleMonths = new Map(allClientCycles.map((item: any) => [String(item.id || ""), safeText(item.mes_referencia, 20)]));
      const visibleThroughMonth = cycle.portal_kind === "project" ? monthRef : portalFinanceCutoff(context);
      const financialById = new Map(allFinancial.map((item: any) => [String(item.id || ""), item]));
      const billingItems = allFinancial
        .filter((item: any) =>
          String(item.natureza || "") === "conta_receber"
          && String(item.tipo_movimento || "entrada") === "entrada"
          && ["pendente", "parcial", "atrasado", "pago"].includes(String(item.status_pagamento || ""))
        );
      const belongsToSelectedCycle = (item: any) => {
        if (cycle.portal_kind === "project") return String(item.contrato_id || "") === String(cycle.contrato_id);
        const sameCycle = String(item.ciclo_mensal_id || "") === String(cycle.id || "");
        const sameContractMonth = !item.ciclo_mensal_id
          && Boolean(cycle.contrato_id)
          && String(item.contrato_id || "") === String(cycle.contrato_id || "")
          && Boolean(monthRef)
          && financialCompetency(item, financialById, monthRef, cycleMonths, contract) === monthRef;
        return sameCycle || sameContractMonth;
      };
      const currentCycleFinancialItems = billingItems.filter(belongsToSelectedCycle);
      const isOpen = (item: any) => ["pendente", "parcial", "atrasado"].includes(String(item.status_pagamento || ""));
      // Apenas meses do ciclo ativo ou anteriores no Portal do Cliente.
      // A cobranca futura permanece registrada no Financeiro administrativo.
      const isVisibleMonth = (item: any) => {
        if (cycle.portal_kind === "project") return belongsToSelectedCycle(item);
        const competency = financialCompetency(item, financialById, monthRef, cycleMonths, contract);
        const linkedMonth = cycleMonths.get(String(item.ciclo_mensal_id || "")) || "";
        const dueMonth = safeText(item.data_vencimento, 30).slice(0, 7);
        const postpaidContractPeriod = String(item.origem_lancamento || "") === "contrato"
          && Boolean(contract?.id)
          && String(item.contrato_id || "") === String(contract.id)
          && Number(item.recorrencia_indice || 0) > 0
          && competency === visibleThroughMonth;
        return Boolean(visibleThroughMonth)
          && /^\d{4}-\d{2}$/.test(competency) && competency <= visibleThroughMonth
          && (!/^\d{4}-\d{2}$/.test(linkedMonth) || linkedMonth <= visibleThroughMonth)
          && (!/^\d{4}-\d{2}$/.test(dueMonth) || dueMonth <= visibleThroughMonth || postpaidContractPeriod);
      };
      const financialItems = billingItems
        .filter((item: any) => isVisibleMonth(item) && (isOpen(item) || belongsToSelectedCycle(item)))
        .sort((left: any, right: any) =>
          Number(isOpen(right)) - Number(isOpen(left))
          || String(left.data_vencimento || "").localeCompare(String(right.data_vencimento || ""))
        );
      const openItems = financialItems.filter(isOpen);
      const openAmountFor = (item: any) => {
        const total = safeAmount(item.total_previsto || item.valor_mensal);
        const settled = Math.min(total, safeAmount(item.total_baixado));
        const hasStoredBalance = item?.saldo_aberto !== undefined && item?.saldo_aberto !== null && item?.saldo_aberto !== "";
        const storedBalance = Number(item.saldo_aberto);
        return hasStoredBalance && Number.isFinite(storedBalance) ? Math.max(0, storedBalance) : Math.max(0, total - settled);
      };
      const settledAmountFor = (item: any) => {
        const total = safeAmount(item.total_previsto || item.valor_mensal);
        if (String(item.status_pagamento || "") === "pago") return total;
        return Math.min(total, safeAmount(item.total_baixado));
      };
      const openTotal = openItems.reduce((sum: number, item: any) => sum + openAmountFor(item), 0);
      const paidTotal = currentCycleFinancialItems.filter(isVisibleMonth)
        .reduce((sum: number, item: any) => sum + settledAmountFor(item), 0);
      const today = new Date().toISOString().slice(0, 10);
      const overdueOpenItems = openItems.filter((item: any) =>
        safeText(item.data_vencimento, 30).slice(0, 10) < today
        || item.status_pagamento === "atrasado");
      const overdueTotal = overdueOpenItems.reduce((sum: number, item: any) => sum + openAmountFor(item), 0);
      const upcomingTotal = Math.max(0, openTotal - overdueTotal);
      const nextDueDate = safeText(openItems
        .filter((item: any) => safeText(item.data_vencimento, 30) >= today)
        .sort((left: any, right: any) => String(left.data_vencimento).localeCompare(String(right.data_vencimento)))[0]?.data_vencimento, 30);

      const validPieceIds = new Set(activePieces.map((item: any) => String(item.id || "")));
      const scriptRows = (Array.isArray(roteiroRows) ? roteiroRows : [])
        .filter((item: any) => portalScopeRecord(item, cycle))
        .filter((item: any) => !item.peca_conteudo_id || validPieceIds.has(String(item.peca_conteudo_id || "")))
        .filter((item: any) => Boolean(scriptClientPdfUrl(item)));
      const scriptItems = scriptRows.map((item: any) => {
        const titles = Array.isArray(item.titulos) ? item.titulos.map((title: any) => safeText(title, 240)).filter(Boolean) : [];
        const quantity = Math.max(1, Number(item.quantidade_roteiros || titles.length || 1));
        return {
          id: safeText(item.id, 120),
          pieceId: safeText(item.peca_conteudo_id, 120),
          title: quantity > 1 ? `${quantity} roteiros do ciclo` : (titles[0] || "Roteiro"),
          titles,
          quantity,
          pdfUrl: scriptClientPdfUrl(item),
          savedAt: safeText(item.drive_cliente_pdf_saved_at || item.drive_pdf_saved_at || item.gerado_em, 80),
          approvalStatus: scriptApprovalStatus(item.aprovacao_cliente_status),
          approvalComment: safeText(item.aprovacao_cliente_comentario, 5000),
          approvedAt: safeText(item.aprovacao_cliente_em, 80),
          adjustmentRequestedAt: safeText(item.ajuste_cliente_solicitado_em, 80),
        };
      });

      return Response.json({
        company: {
          name: safeText(companySettings?.nome_fantasia || companySettings?.razao_social || company?.nome, 240),
          legalName: safeText(companySettings?.razao_social, 240),
          document: safeText(companySettings?.cpf_cnpj, 80),
          logoUrl: safeText(companySettings?.logo_url, 5000),
        },
        portal: {
          currentCycleId: safeText(context.currentCycle?.id, 120),
          selectedCycleId: safeText(cycle.id, 120),
          cycles: (Array.isArray(cycles) ? cycles : []).map((item: any) => ({
            id: safeText(item.id, 120),
            kind: item.portal_kind || "cycle",
            accessUntil: safeText(item.portal_expires_at, 30),
            month: safeText(item.mes_referencia, 20),
            dueDate: safeText(item.prazo_do_mes, 30),
            name: safeText(item.nome_ciclo, 240),
            archived: item.arquivado === true,
            status: cycleStatus(item.status_do_ciclo),
            progress: Number(item.percentual_do_ciclo || 0),
            isCurrent: String(item.id || "") === String(context.currentCycle?.id || ""),
          })),
        },
        cycle: {
          id: safeText(cycle.id, 120),
          archived: cycle.arquivado === true,
          kind: cycle.portal_kind || "cycle",
          accessUntil: safeText(cycle.portal_expires_at, 30),
          name: safeText(cycle.nome_ciclo, 240),
          month: safeText(cycle.mes_referencia, 20),
          dueDate: safeText(cycle.prazo_do_mes, 30),
          status: cycleStatus(cycle.status_do_ciclo),
          progress: Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0,
          clientName: safeText(client?.nome_fantasia && client?.nome && String(client.nome_fantasia).trim().toLocaleLowerCase("pt-BR") !== String(client.nome).trim().toLocaleLowerCase("pt-BR") ? `${String(client.nome_fantasia).trim()} · ${String(client.nome).trim()}` : client?.nome_fantasia || client?.nome, 240),
          planName: safeText(product?.nome_produto || contract?.nome_contrato, 240),
          deliverablesFolderUrl: deliverablesAccessReady ? driveUrl(projectMedia ? projectMedia.deliverablesId : cycle.driveEntregaveisFolderId,projectMedia?.deliverablesResourceKey) : "",
          selectedMediaFolderUrl: selectedMediaAccessReady ? driveUrl(cycle.driveProjetosFolderId) : "",
          rawMediaFolders: projectMedia?.rawFolders.map(folder=>({label:folder.label,url:driveUrl(folder.id,folder.resourceKey)})) || [],
          scriptsFolderUrl: scriptItems.length ? driveUrl(cycle.driveRoteirosFolderId) : "",
        },
        metrics: {
          tasksCompleted: taskDone,
          tasksTotal: publicStages.length,
          deliverablesCompleted: pieceDone,
          deliverablesTotal: activePieces.length,
        },
        tasks: publicStages,
        schedule,
        contract: publicContractSummary(contractDocument, contractAcceptance),
        finance: {
          visibleThroughMonth,
          openTotal,
          overdueTotal,
          upcomingTotal,
          paidTotal,
          nextDueDate,
          items: financialItems.map((item: any) => ({
            id: safeText(item.id, 120),
            amount: safeAmount(item.total_previsto || item.valor_mensal),
            settledAmount: settledAmountFor(item),
            openBalance: openAmountFor(item),
            dueDate: safeText(item.data_vencimento, 30),
            paidDate: safeText(item.data_pagamento, 30),
            competency: cycle.portal_kind === "project" ? monthRef : financialCompetency(item, financialById, monthRef, cycleMonths, contract),
            statusKey: safeText(item.status_pagamento, 40),
            status: financialStatus(item.status_pagamento),
          })),
        },
        scripts: {
          available: scriptItems.length > 0,
          folderUrl: scriptItems.length ? driveUrl(cycle.driveRoteirosFolderId) : "",
          items: scriptItems,
        },
        files: [],
        deliverables: activePieces.map((item: any) => ({
          id: safeText(item.id, 120),
          name: safeText(item.nome_peca, 240),
          title: safeText(item.tema_titulo, 500),
          type: safeText(item.tipo_de_peca, 80),
          channel: safeText(item.canal, 80),
          status: publicStatus(item.status_da_peca),
          statusKey: pieceWorkflowStatus(item.status_da_peca),
          publicationDate: safeText(item.data_publicacao_real || item.data_publicacao_prevista, 30),
          finalUrl: ["aguardando_aprovacao", "aprovado", "publicado"].includes(pieceWorkflowStatus(item.status_da_peca)) ? safeText(item.link_do_arquivo, 5000) : "",
          quantityMode: safeText(item.controle_entregavel, 40),
          quantityTotal: Math.max(0, Number(item.quantidade_total) || 0),
          quantityCompleted: Math.max(0, Number(item.quantidade_concluida) || 0),
          clientComment: safeText(item.comentario_cliente, 5000),
        })),
      }, {
        headers: { "cache-control": "private, max-age=15", "x-content-type-options": "nosniff" },
      });
    }

    const user = await base44.auth.me();
    if (!user) return Response.json({ error: "Autenticação necessária." }, { status: 401 });
    const access = await resolveAccessProfile(user, entities, { now: () => new Date(), allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    const requestedProject = safeText(body?.cycleId, 120).startsWith("project:");
    if (!access.allowed || !access.rawProfile || !canAccessModule(access.rawProfile, requestedProject ? "projetos" : "ciclos")) {
      return Response.json({ error: "Acesso negado." }, { status: 403 });
    }

    const empresaId = String(access.rawProfile.empresa_id || "");

    // A equipe valida o PIN existente para compor o compartilhamento.
    // Diferentemente de "verify_pin" (acesso público), esta ação é autenticada,
    // isolada por empresa e NÃO abre sessão do Portal nem altera o PIN ou
    // os contadores de tentativas do próprio cliente.
    if (operation === "verify_share_pin") {
      const clientId = safeText(body?.clientId, 120);
      const pin = safeText(body?.pin, 10);
      if (!clientId || !validPortalPin(pin)) {
        return Response.json({ error: "Informe os quatro números do PIN existente.", code: "PORTAL_PIN_INVALID_FORMAT" }, { status: 400 });
      }
      const client = await entities.Cliente.get(clientId).catch(() => null);
      if (!client || String(client.empresa_id || "") !== empresaId) {
        return Response.json({ error: "Cliente não encontrado.", code: "PORTAL_CLIENT_NOT_FOUND" }, { status: 404 });
      }
      const credential = await portalCredential(entities, empresaId, clientId);
      if (!credential?.pin_hash) {
        return Response.json({ error: "O PIN ainda não foi configurado para este cliente.", code: "PORTAL_PIN_NOT_CONFIGURED" }, { status: 423 });
      }
      const secret = portalPinSecret();
      if (!secret) {
        return Response.json({ error: "A segurança do Portal do Cliente não está configurada.", code: "PORTAL_PIN_SECURITY_NOT_CONFIGURED" }, { status: 503 });
      }
      const shareLockedUntil = Date.parse(safeText(credential.share_locked_until, 80));
      if (Number.isFinite(shareLockedUntil) && shareLockedUntil > Date.now()) {
        return Response.json({
          error: "Muitas tentativas de conferência do PIN. Aguarde alguns minutos ou envie sem PIN.",
          code: "PORTAL_SHARE_PIN_LOCKED",
        }, { status: 429 });
      }
      const valid = await verifyPortalPin(pin, clientId, credential.pin_hash, secret);
      if (!valid) {
        const attempts = Math.max(0, Number(credential.share_failed_attempts || 0)) + 1;
        await entities.ClientPortalCredential.update(credential.id, {
          share_failed_attempts: attempts >= 5 ? 0 : attempts,
          share_locked_until: attempts >= 5 ? new Date(Date.now() + 10 * 60_000).toISOString() : "",
        });
      } else if (credential.share_failed_attempts || credential.share_locked_until) {
        await entities.ClientPortalCredential.update(credential.id, {
          share_failed_attempts: 0, share_locked_until: "",
        });
      }
      return Response.json({ ok: true, valid }, {
        headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
      });
    }

    if (operation === "set_client_pin") {
      const clientId = safeText(body?.clientId, 120);
      const pin = safeText(body?.pin, 10);
      if (!clientId || !validPortalPin(pin)) return Response.json({ error: "O PIN deve ter exatamente 4 números.", code: "PORTAL_PIN_INVALID_FORMAT" }, { status: 400 });
      const client = await entities.Cliente.get(clientId).catch(() => null);
      if (!client || String(client.empresa_id || "") !== empresaId) return Response.json({ error: "Cliente não encontrado." }, { status: 404 });
      const secret = portalPinSecret();
      if (!secret) return Response.json({ error: "A segurança do Portal do Cliente não está configurada.", code: "PORTAL_PIN_SECURITY_NOT_CONFIGURED" }, { status: 503 });
      const timestamp = new Date().toISOString();
      const current = await portalCredential(entities, empresaId, clientId);
      const data = {
        pin_hash: await hashPortalPin(pin, clientId, secret),
        pin_updated_at: timestamp, failed_attempts: 0, last_failed_at: "", locked_until: "",
        share_failed_attempts: 0, share_locked_until: "",
      };
      let savedCredential: any = null;
      if (current?.id) savedCredential = await entities.ClientPortalCredential.update(current.id, data);
      else savedCredential = await entities.ClientPortalCredential.create({ empresa_id: empresaId, cliente_id: clientId, created_at: timestamp, ...data });
      await consolidatePortalCredentials(entities, empresaId, clientId, safeText(savedCredential?.id || current?.id, 120));
      await entities.EventoSistema.create({
        empresa_id: empresaId, entidade: "ClientPortalCredential", registro_id: clientId, acao: current?.id ? "update" : "create",
        dados_anteriores: "{}", dados_posteriores: JSON.stringify({ pin_changed: true }),
        usuario_id: safeText(user.id || user.email, 180), origem: "usuario", comando: "client_portal_pin_set",
        correlation_id: crypto.randomUUID(), causation_id: "", status_processamento: "nao_aplicavel",
        processado_pelo_agente: false, erro_processamento: "", data_evento: timestamp,
      }).catch(() => undefined);
      return Response.json({ ok: true, changedAt: timestamp });
    }

    const cycleId = safeText(body?.cycleId, 120);
    if (!cycleId) return Response.json({ error: "Ciclo não informado." }, { status: 400 });
    const rawTarget = await rawPortalTarget(entities, cycleId);
    if (!rawTarget || String(rawTarget.empresa_id || "") !== empresaId) return Response.json({ error: "Acompanhamento não encontrado." }, { status: 404 });
    const cycle = operation === "get_or_create" ? await eligiblePortalTarget(entities, cycleId, empresaId, String(rawTarget.cliente_id || "")) : rawTarget;
    if (!cycle || (operation === "get_or_create" && cycle.arquivado === true)) return Response.json({ error: "Este acompanhamento não possui acesso vigente." }, { status: 409 });
    const shareAnchorFields = requestedProject ? { project_id: cycleId.slice(8) } : { cycle_id: cycleId };

    if (operation === "get_or_create") {
      const clientId = safeText(cycle.cliente_id, 120);
      const client = clientId ? await entities.Cliente.get(clientId).catch(() => null) : null;
      if (!client || String(client.empresa_id || "") !== empresaId) return Response.json({ error: "Cliente não encontrado." }, { status: 404 });
      let credential = await portalCredential(entities, empresaId, clientId);
      let initialPin = "";
      if (!credential?.pin_hash) {
        const secret = portalPinSecret();
        if (!secret) return Response.json({ error: "Configure a chave de segurança do Portal do Cliente antes de compartilhar.", code: "PORTAL_PIN_SECURITY_NOT_CONFIGURED" }, { status: 503 });
        initialPin = generatePortalPin();
        const timestamp = new Date().toISOString();
        credential = await entities.ClientPortalCredential.create({ empresa_id: empresaId, cliente_id: clientId, pin_hash: await hashPortalPin(initialPin, clientId, secret), pin_updated_at: timestamp, created_at: timestamp, failed_attempts: 0, last_failed_at: "", locked_until: "", share_failed_attempts: 0, share_locked_until: "", ...portalLoginIdentity(client) });
        await consolidatePortalCredentials(entities, empresaId, clientId, safeText(credential?.id, 120));
      }
      const clientShares = await portalFilterStrict(
        entities.CycleShare,
        { client_id: clientId, empresa_id: empresaId, enabled: true },
        "created_at",
        20,
      );
      const cycleShares = await portalFilterStrict(
        entities.CycleShare,
        { ...shareAnchorFields, empresa_id: empresaId, enabled: true },
        "created_at",
        20,
      );
      let share = clientShares[0] || cycleShares[0] || null;
      let shareCreated = false;
      if (!share) {
        share = await entities.CycleShare.create({
          empresa_id: empresaId,
          client_id: clientId,
          ...shareAnchorFields,
          token: randomToken(),
          enabled: true,
          created_at: new Date().toISOString(),
          created_by_user_id: safeText(user.id, 160),
        });
        shareCreated = true;
      } else if (!share.client_id) {
        share = await entities.CycleShare.update(share.id, { client_id: clientId });
      }
      if (credential?.id) {
        const refreshed = await entities.ClientPortalCredential.update(credential.id, portalLoginIdentity(client)).catch(() => null);
        if (refreshed) credential = refreshed;
        await consolidatePortalCredentials(entities, empresaId, clientId, safeText(credential?.id, 120));
      }

      let automaticWhatsApp = false;
      let whatsappDeliveryStatus = "not_requested";
      const explicitWhatsAppSend = body?.sendWhatsApp === true;
      const shouldSendWhatsApp = Boolean(client?.telefone_whatsapp) && (explicitWhatsAppSend || initialPin || shareCreated);
      if (shouldSendWhatsApp) {
        const portalUrl = nextOSPublicOrigin() + "/portal?c=" + encodeURIComponent(cycleId);
        const requestKey = explicitWhatsAppSend
          ? safeText(body?.shareRequestId || "legacy", 160)
          : safeText(credential?.pin_updated_at || share.created_at, 120);
        const delivery = await sendPortalAccessOnce({
          entities,
          empresaId,
          client,
          portalUrl,
          initialPin,
          notificationKey: explicitWhatsAppSend
            ? "portal:manual-share:" + clientId + ":" + cycleId + ":" + requestKey
            : "portal:access:" + clientId + ":" + requestKey,
        }).catch(() => null);
        automaticWhatsApp = Boolean(delivery?.sent || delivery?.duplicate);
        whatsappDeliveryStatus = automaticWhatsApp
          ? "sent"
          : delivery?.unavailable || delivery?.selfRecipient
            ? "unavailable"
            : "failed";
      }
      return Response.json({
        token: share.token,
        enabled: true,
        initialPin,
        pinConfigured: true,
        permanent: true,
        automaticWhatsApp,
        whatsappDeliveryStatus,
      });
    }

    if (operation === "revoke") {
      const existing = await entities.CycleShare.filter({ ...shareAnchorFields, empresa_id: empresaId, enabled: true }, "-created_date", 20);
      await Promise.all((Array.isArray(existing) ? existing : []).map((share: any) => entities.CycleShare.update(share.id, {
        enabled: false,
        revoked_at: new Date().toISOString(),
      })));
      return Response.json({ revoked: true });
    }

    return Response.json({ error: "Operação inválida." }, { status: 400 });
  } catch {
    return Response.json({ error: "Não foi possível processar o compartilhamento agora." }, { status: 500 });
  } finally {
    base44.cleanup?.();
  }
}

export async function handleRequest(request: Request, createClient: (request: Request) => any = createClientFromRequest) {
  const response = await handlePortalRequest(request, createClient);
  // Never cache authenticated portal data, documents, or PIN failure responses.
  response.headers.set("Cache-Control", "no-store, private");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
