import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canAccessModule, normalizeRole, planHasCapability } from "../../shared/nextos-access.ts";
import { contractPeriodForCycle, formatPeriodRangeNumeric } from "../../shared/contract-period.ts";
import {
  ensureClientPortalAccess,
  nextOSPublicOrigin,
  sendNotificationBatch,
  type MirrorNotificationItem,
} from "../../shared/whatsapp-notification-delivery.ts";

export type ProcessWhatsAppNotificationsDependencies = {
  createClient?: (request: Request) => any;
  envGet?: (name: string) => string | undefined;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

const defaultDependencies: ProcessWhatsAppNotificationsDependencies = {
  createClient: createClientFromRequest,
};

function safeText(value: unknown, max = 1000) {
  return String(value ?? "").trim().slice(0, max);
}

function parseJson(value: unknown) {
  try { return JSON.parse(String(value || "{}")); } catch { return {}; }
}

function hasOwn(value: any, key: string) {
  return Boolean(value && Object.prototype.hasOwnProperty.call(value, key));
}

function formatDateShort(value: unknown) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(safeText(value, 20));
  return match ? `${match[3]}/${match[2]}` : safeText(value, 20);
}

function formatMoneyBRL(value: unknown) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return "";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(amount).replace(/[\u00a0\u202f]/g, " ");
}

function clientFinanceDescription(finance: any) {
  const raw = safeText(finance?.descricao || finance?.registro_financeiro || "Cobrança", 260);
  const description = raw.includes("|") ? safeText(raw.split("|").slice(1).join("|"), 220) : raw;
  const openAmount = Number(finance?.saldo_aberto);
  const totalAmount = Number(finance?.total_previsto);
  const amount = Number.isFinite(openAmount) && openAmount > 0
    ? openAmount
    : (Number.isFinite(totalAmount) && totalAmount > 0 ? totalAmount : 0);
  return {
    description: description || "Cobrança",
    amount: formatMoneyBRL(amount),
  };
}

function eventDedupKey(row: any, entity: string, id: string, command: string) {
  const timestamp = Date.parse(safeText(row?.data_evento || row?.created_date, 100));
  const bucket = Number.isFinite(timestamp) ? Math.floor(timestamp / 300000) : safeText(row?.id || row?.correlation_id, 120);
  const action = command || safeText(row?.acao, 120) || "evento";
  return `event:${entity || "evento"}:${id || "sem-registro"}:${action}:${bucket}`;
}

function localDateTime(date: string, time = "23:59") {
  const parsed = new Date(`${date}T${time || "23:59"}:00-03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function encode(value: unknown) {
  return encodeURIComponent(safeText(value, 300));
}

function pieceRoute(piece: any, cycleId = "") {
  const id = safeText(piece?.id, 160);
  const cycle = safeText(cycleId || piece?.ciclo_mensal_id, 160);
  if (cycle && id) return `/os/pecas?ciclo=${encode(cycle)}&peca=${encode(id)}&abrir=grupo`;
  if (cycle) return `/os/pecas?ciclo=${encode(cycle)}&abrir=grupo`;
  return "/os/pecas";
}

function eventModule(entity: string, command: string) {
  if (entity === "RoteiroGeracao" || command.includes("script")) return "roteiros_ia";
  if (entity === "PecaConteudo" || command.includes("deliverable") || command === "UploadArquivoNoDrive" || command.startsWith("social_publication")) return "pecas";
  if (entity === "Cliente") return "clientes";
  if (entity === "Contrato" || entity === "ContratoAceiteEletronico" || command.includes("contract")) return "contratos";
  if (entity === "Financeiro") return "financeiro";
  if (entity === "Tarefa" || entity === "Agenda") return "tarefas";
  if (entity === "Projeto") return "projetos";
  return "";
}

export function canReceiveInternalItem(profile: any, role: string, item: any) {
  if (profile?.whatsapp_supervisor_geral === true) return true;
  // Admin sem supervisão é perfil técnico: não recebe alertas operacionais.
  if (role === "admin") return false;
  const profileId = safeText(profile?.id, 160);
  const userId = safeText(profile?.user_id, 160);
  const owners = (Array.isArray(item?.ownerIds) ? item.ownerIds : [])