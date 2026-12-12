import { buildWeeklyDeliverySchedule, addCalendarDays } from "./cycle-delivery-deadlines.ts";
import { normalizeAgencyHours } from "./agency-hours.ts";

const SCRIPT_TYPES = new Set(["reels", "video_curto", "video_institucional", "storytelling", "criativo_campanha", "stories"]);
const SCRIPT_PREFIX = /^(?:(?:reel|v[ií]deo|video|story|roteiro)\s*0*(\d+))$/i;
const clean = (value: unknown) => String(value ?? "").trim();
const dateKey = (value: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(clean(value).slice(0, 10)) ? clean(value).slice(0, 10) : "";
const int = (value: unknown) => Math.max(0, Math.min(200, Math.trunc(Number(value) || 0)));
const parseDay = (value: string) => new Date(value + "T12:00:00Z");
const keyDay = (date: Date) => date.toISOString().slice(0, 10);

function easter(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day, 12));
}
function nationalHolidays(year: number) {
  const dates = [
    `${year}-01-01`, `${year}-04-21`, `${year}-05-01`,
    `${year}-09-07`, `${year}-10-12`, `${year}-11-02`,
    `${year}-11-15`, `${year}-11-20`, `${year}-12-25`,
  ];
  const pascoa = easter(year);
  for (const shift of [-48, -47, -2, 60]) {
    const moved = new Date(pascoa.getTime());
    moved.setUTCDate(moved.getUTCDate() + shift);
    dates.push(keyDay(moved));
  }
  return new Set(dates);
}
export function isOperationalBusinessDay(date: string, holidays: string[] = [], hours: unknown = null) {
  const key = dateKey(date);
  if (!key) return false;
  const day = parseDay(key);
  const configuration = normalizeAgencyHours(hours);
  return configuration.days[day.getUTCDay()]?.enabled === true
    && !nationalHolidays(day.getUTCFullYear()).has(key)
    && !holidays.some((holiday) => clean(holiday).slice(0, 10) === key);
}
export function addOperationalBusinessDays(date: string, amount: number, holidays: string[] = [], hours: unknown = null) {
  const start = dateKey(date);
  if (!start) return "";
  let dateCursor = parseDay(start);
  const total = Math.max(0, Math.min(60, Math.trunc(amount)));
  let remaining = total;
  if (!remaining && isOperationalBusinessDay(start, holidays, hours)) return start;
  // Se a data inicial nao for util, a contagem so inicia no proximo expediente.
  for (let tries = 0; tries < 400 && remaining >= 0; tries += 1) {
    dateCursor.setUTCDate(dateCursor.getUTCDate() + 1);
    const key = keyDay(dateCursor);
    if (!isOperationalBusinessDay(key, holidays, hours)) continue;
    remaining -= 1;
    if (remaining <= 0) return key;
  }
  return "";
}

export function cycleVideoTotal(product: any, pieces: any[] = []) {
  const fromProduct = Array.isArray(product?.entregaveis)
    ? product.entregaveis.reduce((sum: number, item: any) =>
      sum + (SCRIPT_TYPES.has(clean(item?.tipo).toLowerCase()) ? int(item?.quantidade) : 0), 0)
    : 0;
  const configured = fromProduct || int(product?.qtd_videos);
  const fromPieces = pieces.filter((piece) => piece?.arquivado !== true && piece?.status_da_peca !== "cancelado"
    && SCRIPT_TYPES.has(clean(piece?.tipo_de_peca).toLowerCase())).length;
  return Math.min(50, Math.max(configured, fromPieces));
}

function generationApproved(generation: any) {
  const approvedAt = Date.parse(clean(generation?.aprovacao_cliente_em));
  const revisedAt = Date.parse(clean(generation?.ultima_revisao_em));
  return generation?.aprovacao_cliente_status === "aprovado"
    && (!Number.isFinite(revisedAt) || Number.isFinite(approvedAt) && revisedAt <= approvedAt);
}
function generationTargets(generation: any, pieces: any[], total: number, taken: Set<number>, cursor: number) {
  const linked = pieces.find((piece) => clean(piece.id) === clean(generation.peca_conteudo_id));
  const linkedIndex = int(linked?.ordem_da_peca);
  if (linkedIndex >= 1 && linkedIndex <= total) return [linkedIndex];
  const count = Math.min(total, int(generation.quantidade_roteiros));
  if (!count) return [];
  const explicit: number[] = [];
  for (const title of (Array.isArray(generation.titulos) ? generation.titulos : [])) {
    const match = clean(title).match(/(?:^|\b)(?:reel|v[ií]deo|video|roteiro)\s*0*(\d+)\b/i);
    const index = int(match?.[1]);
    if (index > 0 && index <= total && !explicit.includes(index)) explicit.push(index);
  }
  if (explicit.length === count) return explicit;
  // Gerações antigas sem indice usam sequencia em ordem de criacao.
  // Nunca sobrescrever a associacao de outro pacote na mesma contagem.
  const selected: number[] = [];
  for (let index = Math.max(1, cursor); index <= total && selected.length < count; index += 1) {
    if (!taken.has(index)) selected.push(index);
  }
  for (let index = 1; index <= total && selected.length < count; index += 1) {
    if (!taken.has(index) && !selected.includes(index)) selected.push(index);
  }
  return selected;
}
export type WeeklyScriptMilestone = {
  index: number;
  week: number;
  title: string;
  due: string;
  recordingDue: string;
  editingDue: string;
  publicationDue: string;
  needsReplan: boolean;
  state: "pendente" | "gerado" | "liberado";
  generated: boolean;
  released: boolean;
  source: string;
  generationId: string;
  manualId: string;
  link: string;
};
export function buildWeeklyScriptPlan(input: {
  cycle: any; product: any; tasks?: any[]; pieces?: any[]; generations?: any[];
  manual?: any[]; holidays?: string[]; agencyHours?: unknown;
}) {
  const { cycle, product } = input;
  const pieces = (input.pieces || []).filter((item: any) =>
    item?.arquivado !== true && item?.status_da_peca !== "cancelado" && clean(item.ciclo_mensal_id) === clean(cycle?.id));
  const total = cycleVideoTotal(product, pieces);
  const start = dateKey(cycle?.periodo_inicio || cycle?.data_inicio);
  const holidays = input.holidays || [];
  const hours = input.agencyHours || null;
  const planningDue = addOperationalBusinessDays(start, 3, holidays, hours);
  const planningTask = (input.tasks || []).find((item: any) => item?.tipo === "planejamento"
    && clean(item.ciclo_mensal_id) === clean(cycle?.id) && item?.status === "concluida");
  const planningReadyAt = dateKey(planningTask?.data_conclusao);
  const firstScriptStart = planningReadyAt || planningDue;
  const schedule = buildWeeklyDeliverySchedule(cycle, total);
  const items: WeeklyScriptMilestone[] = schedule.map((step) => {
    const openingWeek = addCalendarDays(start, Math.max(0, step.week - 1) * 7);
    const begin = step.week === 1 ? firstScriptStart : openingWeek;
    const scriptDue = addOperationalBusinessDays(begin, 2, holidays, hours);
    return {
      index: step.index, week: step.week, title: `Vídeo ${step.index}`,
      due: scriptDue,
      recordingDue: step.recordingDue, editingDue: step.editingDue,
      publicationDue: step.deliveryDue,
      needsReplan: Boolean(scriptDue && step.recordingDue && scriptDue > step.recordingDue),
      state: "pendente",
      generated: false, released: false, source: "", generationId: "", manualId: "", link: "",
    };
  });
  const byIndex = new Map(items.map((item) => [item.index, item]));
  const taken = new Set<number>();
  let nextIndex = 1;
  const generations = [...(input.generations || [])].filter((generation) =>
    clean(generation.ciclo_mensal_id) === clean(cycle?.id)
    && (!generation.empresa_id || clean(generation.empresa_id) === clean(cycle?.empresa_id))
    && (!generation.cliente_id || clean(generation.cliente_id) === clean(cycle?.cliente_id)))
    .sort((a, b) => clean(a.gerado_em || a.created_date).localeCompare(clean(b.gerado_em || b.created_date)));
  for (const generation of generations) {
    const targets = generationTargets(generation, pieces, total, taken, nextIndex);
    for (const index of targets) {
      const item = byIndex.get(index);
      if (!item) continue;
      // Novas revisoes e lotes nao rebaixam um roteiro ja liberado.
      const approved = generationApproved(generation);
      if (!item.released && (approved || !item.generated)) {
        item.generated = true;
        item.released = approved;
        item.state = approved ? "liberado" : "gerado";
        item.source = "ia";
        item.generationId = clean(generation.id);
        item.link = clean(generation.drive_producao_pdf_url || generation.drive_cliente_pdf_url || generation.drive_pdf_url);
      }
      taken.add(index);
    }
    while (taken.has(nextIndex) && nextIndex <= total) nextIndex++;
  }
  // Confirmação individual manual do responsável prevalece apenas naquele vídeo.
  for (const record of (input.manual || []).filter((row: any) =>
    clean(row.ciclo_mensal_id) === clean(cycle?.id) && clean(row.empresa_id) === clean(cycle?.empresa_id))) {
    const item = byIndex.get(int(record.indice_video));
    if (!item) continue;
    const state = clean(record.status);
    if (!["gerado", "liberado"].includes(state)) continue;
    item.generated = true;
    item.released = state === "liberado" || item.released;
    item.state = item.released ? "liberado" : "gerado";
    item.source = item.released && state !== "liberado" ? item.source : "manual";
    item.manualId = clean(record.id);
    item.link = clean(record.link_roteiro) || item.link;
  }
  return {
    cycleId: clean(cycle?.id), total,
    generatedCount: items.filter((item) => item.generated).length,
    releasedCount: items.filter((item) => item.released).length,
    pendingCount: items.filter((item) => !item.released).length,
    briefingDue: planningDue, planningDue,
    items, ready: total > 0 && items.every((item) => item.released),
  };
}
