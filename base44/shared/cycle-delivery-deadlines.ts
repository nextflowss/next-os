const VIDEO_DELIVERY_TYPES = new Set(["reels", "video_curto", "video_institucional", "storytelling", "criativo_campanha"]);

export type DeliveryMilestone = {
  index: number;
  week: number;
  recordingDue: string;
  editingDue: string;
  deliveryDue: string;
};

function dateKey(value: unknown) {
  const key = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : "";
}

function parseDate(value: unknown) {
  const key = dateKey(value);
  if (!key) return null;
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function addCalendarDays(value: string, amount: number) {
  const date = parseDate(value);
  if (!date) return "";
  date.setUTCDate(date.getUTCDate() + Number(amount || 0));
  return toKey(date);
}

function cycleStart(cycle: any) {
  return dateKey(cycle?.periodo_inicio || cycle?.data_inicio);
}

function cycleEnd(cycle: any) {
  return dateKey(cycle?.periodo_fim || cycle?.prazo_do_mes);
}

function inclusiveDays(start: string, end: string) {
  const a = parseDate(start);
  const b = parseDate(end);
  if (!a || !b) return 0;
  return Math.max(1, Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1);
}

function weekCounts(total: number, waves = 4) {
  const safe = Math.max(0, Math.trunc(Number(total || 0)));
  const base = Math.floor(safe / waves);
  const remainder = safe % waves;
  return Array.from({ length: waves }, (_, index) => base + (index < remainder ? 1 : 0));
}

function waveForIndex(index: number, total: number) {
  const counts = weekCounts(total, 4);
  let cursor = 0;
  for (let wave = 0; wave < counts.length; wave += 1) {
    cursor += counts[wave];
    if (index < cursor) return wave + 1;
  }
  return 4;
}

function waveDeliveryDue(cycle: any, wave: number) {
  const start = cycleStart(cycle);
  const end = cycleEnd(cycle);
  if (!start || !end) return end || start || "";
  const duration = inclusiveDays(start, end);
  const weeklyOffset = wave * 7 - 1;
  return addCalendarDays(start, Math.min(Math.max(0, duration - 1), weeklyOffset));
}

export function buildWeeklyDeliverySchedule(cycle: any, total: number): DeliveryMilestone[] {
  const safe = Math.max(0, Math.trunc(Number(total || 0)));
  const start = cycleStart(cycle);
  if (!safe || !start) return [];
  return Array.from({ length: safe }, (_, index) => {
    const week = waveForIndex(index, safe);
    const deliveryDue = waveDeliveryDue(cycle, week);
    const recordingDueCandidate = addCalendarDays(deliveryDue, -4);
    const editingDueCandidate = addCalendarDays(deliveryDue, -2);
    const recordingDue = recordingDueCandidate && recordingDueCandidate < start ? start : recordingDueCandidate;
    const editingDue = editingDueCandidate && editingDueCandidate < start ? start : editingDueCandidate;
    return { index: index + 1, week, recordingDue, editingDue, deliveryDue };
  });
}

export function initialTaskDeadline(cycle: any, order: number, videoTotal: number) {
  const start = cycleStart(cycle);
  const schedule = buildWeeklyDeliverySchedule(cycle, Math.max(1, videoTotal || 1));
  const first = schedule[0];
  if (!start) return cycleEnd(cycle);
  if (order === 1) return start;
  if (order === 2 || order === 3 || order === 4) return addCalendarDays(start, 1);
  if (order === 5) return first?.recordingDue || cycleEnd(cycle);
  if (order === 6) return first?.editingDue || cycleEnd(cycle);
  if (order === 7) return first?.deliveryDue || cycleEnd(cycle);
  return cycleEnd(cycle);
}

export function nextTaskDeadline(task: any, cycle: any, pieces: any[]) {
  const openPieces = (Array.isArray(pieces) ? pieces : [])
    .filter((piece) => piece?.arquivado !== true && !["cancelado", "publicado"].includes(String(piece?.status_da_peca || "")))
    .sort((a, b) => Number(a?.ordem_da_peca || 0) - Number(b?.ordem_da_peca || 0));
  const order = Number(task?.ordem || 0);
  const openVideoPieces = openPieces.filter((piece) => VIDEO_DELIVERY_TYPES.has(String(piece?.tipo_de_peca || "")));
  if (order <= 4) return initialTaskDeadline(cycle, order, Math.max(1, openVideoPieces.length || openPieces.length || pieces?.length || 1));
  if (order === 5) {
    if (!openVideoPieces.length) return "";
    const next = openVideoPieces.find((piece) => !String(piece?.link_brutos || "").trim());
    return next ? String(next?.prazo_gravacao || "").slice(0, 10) : "";
  }
  if (order === 6) {
    if (!openVideoPieces.length) return "";
    const next = openVideoPieces.find((piece) =>
      !String(piece?.link_do_arquivo || "").trim()
      && !["aguardando_aprovacao", "aprovado"].includes(String(piece?.status_da_peca || "")));
    return next ? String(next?.prazo_edicao || "").slice(0, 10) : "";
  }
  if (order === 7) {
    if (!openPieces.length) return "";
    const next = openPieces[0];
    return String(next?.prazo || next?.data_publicacao_prevista || "").slice(0, 10);
  }
  return String(task?.prazo || cycleEnd(cycle) || "").slice(0, 10);
}
