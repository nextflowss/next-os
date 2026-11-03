import { currentLocalMonth, pieceMonth } from "@/features/os/pecas/deliverablesFilters";
import { OPERATIONAL_WINDOW_KEY, cycleInOperationalWindow, projectInOperationalWindow, taskInOperationalWindow, pieceInOperationalWindow } from "@/features/os/operational-window";

const monthKey = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || "").slice(0, 7)) ? String(value).slice(0, 7) : "";
export const cycleMonth = (cycle) => monthKey(cycle?.mes_referencia) || monthKey(cycle?.prazo_do_mes);

/** Mesmo criterio de Entregaveis: competencia do ciclo; avulsos por previsao/prazo. */
export function selectDashboardMonth({ ciclos = [], projetos = [], tarefas = [], pecas = [], month = OPERATIONAL_WINDOW_KEY, today = "" }) {
  const cycles = new Map(ciclos.map((item) => [item.id, item]));
  const projects = new Map(projetos.map((item) => [item.id, item]));
  const pieces = new Map(pecas.map((item) => [item.id, item]));
  const effectivePieceMonth = (item) => {
    const cycle = cycles.get(item.ciclo_mensal_id);
    return cycleMonth(cycle) || pieceMonth(item, cycle);
  };
  const effectiveTaskMonth = (item) => cycleMonth(cycles.get(item.ciclo_mensal_id))
    || (item.peca_conteudo_id ? effectivePieceMonth(pieces.get(item.peca_conteudo_id) || {}) : "")
    || monthKey(item.prazo);
  const months = new Set([currentLocalMonth()]);
  for (const cycle of ciclos) if (cycleMonth(cycle)) months.add(cycleMonth(cycle));
  for (const piece of pecas) if (effectivePieceMonth(piece)) months.add(effectivePieceMonth(piece));
  for (const task of tarefas) if (effectiveTaskMonth(task)) months.add(effectiveTaskMonth(task));

  if (month === OPERATIONAL_WINDOW_KEY) {
    return {
      ciclos: ciclos.filter((item) => cycleInOperationalWindow(item, today)),
      tarefas: tarefas.filter((item) => taskInOperationalWindow(item, {
        cycle: cycles.get(item.ciclo_mensal_id),
        project: projects.get(item.projeto_id),
        today,
      })),
      pecas: pecas.filter((item) => pieceInOperationalWindow(item, {
        cycle: cycles.get(item.ciclo_mensal_id),
        project: projects.get(item.projeto_id),
        today,
      })),
      months: [OPERATIONAL_WINDOW_KEY, ...[...months].filter(Boolean).sort((a, b) => b.localeCompare(a))],
      undated: 0,
    };
  }

  return {
    ciclos: ciclos.filter((item) => cycleMonth(item) === month),
    tarefas: tarefas.filter((item) => item.arquivado !== true && effectiveTaskMonth(item) === month),
    pecas: pecas.filter((item) => item.arquivado !== true && effectivePieceMonth(item) === month),
    months: [OPERATIONAL_WINDOW_KEY, ...[...months].filter(Boolean).sort((a, b) => b.localeCompare(a))],
    undated: tarefas.filter((item) => item.arquivado !== true && !effectiveTaskMonth(item)).length
      + pecas.filter((item) => item.arquivado !== true && !effectivePieceMonth(item)).length,
  };
}

export function compactMonthLabel(month) {
  if (month === OPERATIONAL_WINDOW_KEY) return "30 dias";
  if (!monthKey(month)) return "Mês";
  const name = new Date(`${month}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
  return `${name}/${month.slice(2, 4)}`;
}
