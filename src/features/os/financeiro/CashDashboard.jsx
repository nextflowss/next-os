import { useMemo, useState } from "react";
import { BarChart, Bar, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, ChevronDown, ChevronRight, CircleDollarSign, LockKeyhole } from "lucide-react";
import { formatCurrencyBRL } from "@/lib/nextos";
import { buildCashChartData, buildDailyCashSessions, cashHistoryDays, todayKey } from "./cashDashboard";

function formatDate(date) {
  const [year, month, day] = String(date || "").split("-");
  return year && month && day ? `${day}/${month}/${year}` : date;
}

function formatMonthYear(monthKey) {
  const [year, month] = String(monthKey || "").split("-").map(Number);
  if (!year || !month) return monthKey;
  const label = new Date(year, month - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function shiftDateKey(dateKey, offset) {
  const [year, month, day] = String(dateKey || "").split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function inclusiveDays(start, end) {
  const startDate = new Date(`${start}T12:00:00`);
  const endDate = new Date(`${end}T12:00:00`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate > endDate) return 0;
  return Math.floor((endDate.getTime() - startDate.getTime()) / 86400000) + 1;
}

function formatCompactCurrency(value) {
  const amount = Number(value || 0);
  if (Math.abs(amount) >= 1000000) return `R$${(amount / 1000000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (Math.abs(amount) >= 1000) return `R$${(amount / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `R$${amount.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
}

/** @param {any} props */
function BarValueLabel(props) {
  const { x = 0, y = 0, width = 0, value = 0, fill = "currentColor" } = props || {};
  if (!(Number(value) > 0)) return null;
  return (
    <text
      x={Number(x || 0) + Number(width || 0) / 2}
      y={Number(y || 0) - 8}
      fill={fill}
      fontSize="11"
      fontWeight="800"
      textAnchor="middle"
      style={{ whiteSpace: "nowrap" }}
    >
      {formatCompactCurrency(value)}
    </text>
  );
}

export function CashDashboard({ items = [], onOpenSession }) {
  const today = todayKey();
  const [rangeMode, setRangeMode] = useState("7");
  const [customStart, setCustomStart] = useState(() => shiftDateKey(today, -6));
  const [customEnd, setCustomEnd] = useState(today);
  const [openMonth, setOpenMonth] = useState("");

  const sessions = useMemo(() => buildDailyCashSessions(items, { days: cashHistoryDays(items) }), [items]);
  const current = sessions[0]?.movements.length ? sessions[0] : null;
  const monthlySessions = useMemo(() => {
    const groups = [];
    const byMonth = new Map();
    sessions.forEach((session) => {
      const key = session.date.slice(0, 7);
      if (!byMonth.has(key)) {
        const group = { key, sessions: [], entradas: 0, saidas: 0, movements: 0, activeDays: 0 };
        byMonth.set(key, group);
        groups.push(group);
      }
      const group = byMonth.get(key);
      group.sessions.push(session);
      group.entradas += Number(session.entradas || 0);
      group.saidas += Number(session.saidas || 0);
      group.movements += session.movements.length;
      if (session.movements.length > 0) group.activeDays += 1;
    });
    return groups;
  }, [sessions]);

  const chartPeriod = useMemo(() => {
    if (rangeMode !== "custom") {
      const days = Number(rangeMode) || 7;
      return {
        days,
        end: today,
        start: shiftDateKey(today, -(days - 1)),
        label: `Últimos ${days} dias`,
      };
    }
    const days = Math.min(366, inclusiveDays(customStart, customEnd));
    if (!days) {
      return { days: 7, end: today, start: shiftDateKey(today, -6), label: "Período personalizado" };
    }
    return {
      days,
      end: customEnd,
      start: customStart,
      label: `${formatDate(customStart)} a ${formatDate(customEnd)}`,
    };
  }, [rangeMode, customStart, customEnd, today]);

  const chartSessions = useMemo(() => buildDailyCashSessions(items, {
    days: chartPeriod.days,
    referenceDate: chartPeriod.end,
  }), [items, chartPeriod.days, chartPeriod.end]);
  const chartData = useMemo(() => buildCashChartData(chartSessions, chartPeriod.days), [chartSessions, chartPeriod.days]);
  const xAxisInterval = chartData.length > 20 ? Math.ceil(chartData.length / 10) - 1 : chartData.length > 12 ? 1 : 0;
  const barSize = chartData.length >= 30 ? 34 : chartData.length >= 15 ? 42 : 56;
  const barGap = chartData.length >= 30 ? 16 : 14;
  const categoryGap = chartData.length >= 30 ? "4%" : chartData.length >= 15 ? "8%" : "16%";
  const chartMinWidth = chartData.length >= 30 ? 2520 : chartData.length >= 15 ? 1470 : 900;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <SummaryCard label="Caixa de hoje" value={current?.status === "aberto" ? "Aberto" : "Não aberto"} accent={current?.status === "aberto" ? "text-green-400" : "text-muted-foreground"} />
        <SummaryCard label="Entradas de hoje" value={formatCurrencyBRL(current?.entradas || 0)} accent="text-green-400" />
        <SummaryCard label="Saídas de hoje" value={formatCurrencyBRL(current?.saidas || 0)} accent="text-red-400" />
        <SummaryCard label="Saldo do dia" value={formatCurrencyBRL(current?.saldo || 0)} accent="text-foreground" />
      </div>

      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="mb-5 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-next-cyan">Fluxo de Caixa</p>
            <h2 className="mt-1 text-lg font-black">{chartPeriod.label}</h2>
            <p className="mt-1 text-xs text-muted-foreground">Entradas e saídas efetivamente registradas no Caixa.</p>
          </div>

          <div className="grid w-full grid-cols-2 items-end gap-2 sm:w-auto sm:flex sm:flex-wrap">
            <label className="col-span-2 min-w-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:col-auto">
              Período
              <select
                value={rangeMode}
                onChange={(event) => setRangeMode(event.target.value)}
                className="mt-1 block w-full min-w-0 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold normal-case text-foreground outline-none focus:border-next-cyan/50"
              >
                <option value="7">Últimos 7 dias</option>
                <option value="15">Últimos 15 dias</option>
                <option value="30">Últimos 30 dias</option>
                <option value="custom">Escolher período</option>
              </select>
            </label>
            {rangeMode === "custom" ? (
              <>
                <label className="min-w-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  De
                  <input type="date" value={customStart} max={customEnd || undefined} onChange={(event) => setCustomStart(event.target.value)} className="mt-1 block w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-secondary px-2 py-2 text-xs normal-case text-foreground outline-none focus:border-next-cyan/50" />
                </label>
                <label className="min-w-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Até
                  <input type="date" value={customEnd} min={customStart || undefined} onChange={(event) => setCustomEnd(event.target.value)} className="mt-1 block w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-secondary px-2 py-2 text-xs normal-case text-foreground outline-none focus:border-next-cyan/50" />
                </label>
              </>
            ) : null}
          </div>
        </div>

        <div className="h-80 w-full overflow-x-auto">
          <div style={{ minWidth: chartMinWidth }} className="h-full w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} barGap={barGap} barCategoryGap={categoryGap} barSize={barSize} margin={{ top: 24, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.14} />
              <XAxis dataKey="date" tickLine={false} axisLine={false} fontSize={11} interval={xAxisInterval} minTickGap={14} />
              <YAxis tickLine={false} axisLine={false} fontSize={11} width={72} tickFormatter={(value) => formatCompactCurrency(value)} />
              <Tooltip content={<CashTooltip />} cursor={false} />
              <Legend wrapperStyle={{ fontSize: 12, paddingTop: 10 }} />
              <Bar dataKey="entradas" name="Entradas" fill="#22c55e" radius={[8, 8, 0, 0]} maxBarSize={barSize}>
                <LabelList dataKey="entradas" position="top" content={(props) => <BarValueLabel {...props} fill="#22c55e" />} />
              </Bar>
              <Bar dataKey="saidas" name="Saídas" fill="#ef4444" radius={[8, 8, 0, 0]} maxBarSize={barSize}>
                <LabelList dataKey="saidas" position="top" content={(props) => <BarValueLabel {...props} fill="#ef4444" />} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section>
        <div className="mb-3">
          <h2 className="text-lg font-black">Histórico do caixa</h2>
          <p className="text-xs text-muted-foreground">Abra um mês para consultar os dias. O caixa abre no primeiro lançamento do dia e fecha às 23:59.</p>
        </div>
        <div className="space-y-3">
          {monthlySessions.map((month) => {
            const isOpen = openMonth === month.key;
            return (
              <div key={month.key} className="overflow-hidden rounded-2xl border border-border bg-card">
                <button
                  type="button"
                  onClick={() => setOpenMonth((current) => current === month.key ? "" : month.key)}
                  aria-expanded={isOpen}
                  className="grid w-full grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-3 px-4 py-4 text-left transition hover:bg-foreground/[0.025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-cyan/40 md:grid-cols-[minmax(0,1fr)_7.75rem_7.75rem_1.25rem]"
                >
                  <div className="min-w-0">
                    <h3 className="text-base font-black text-foreground">{formatMonthYear(month.key)}</h3>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {month.activeDays} dia(s) com movimento · {month.movements} lançamento(s)
                    </p>
                  </div>
                  <CashCell label="Entradas" value={month.entradas} className="hidden text-green-400 md:block" />
                  <CashCell label="Saídas" value={month.saidas} className="hidden text-red-400 md:block" />
                  {isOpen ? <ChevronDown className="h-5 w-5 text-muted-foreground" /> : <ChevronRight className="h-5 w-5 text-muted-foreground" />}
                </button>

                {isOpen ? (
                  <div className="space-y-2 border-t border-border bg-background/25 p-3">
                    {month.sessions.map((session) => {
                      const hasMovements = session.movements.length > 0;
                      return (
                        <button
                          key={session.date}
                          type="button"
                          onClick={() => onOpenSession?.(session)}
                          className={`grid w-full grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-3 overflow-hidden rounded-xl border bg-card px-3 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-cyan/40 md:grid-cols-[minmax(0,1fr)_7.75rem_7.75rem_7.75rem_1.25rem] ${hasMovements ? "border-border hover:border-next-cyan/30 hover:bg-foreground/[0.025]" : "border-border/70 hover:border-border"}`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className={`shrink-0 rounded-xl border p-2 ${session.status === "aberto" ? "border-green-500/20 bg-green-500/10 text-green-400" : hasMovements ? "border-border bg-secondary text-muted-foreground" : "border-border/70 bg-secondary/40 text-muted-foreground/70"}`}>
                              {session.status === "aberto" ? <CircleDollarSign className="h-4 w-4" /> : <LockKeyhole className="h-4 w-4" />}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="font-bold">{hasMovements ? "Caixa " : "Dia "}{formatDate(session.date)}</h4>
                                {hasMovements ? <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${session.status === "aberto" ? "border-green-500/20 bg-green-500/10 text-green-400" : "border-border bg-muted text-muted-foreground"}`}>{session.status}</span> : null}
                              </div>
                              {hasMovements ? (
                                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                                  <span className="inline-flex items-center gap-1"><CalendarClock className="h-3 w-3" /> Abertura {formatDateTime(session.openedAt)}</span>
                                  <span>Fechamento {formatDateTime(session.closedAt)}</span>
                                  <span>{session.movements.length} lançamento(s)</span>
                                </div>
                              ) : (
                                <p className="mt-1 text-[11px] text-muted-foreground">Não houve movimentação neste dia.</p>
                              )}
                            </div>
                          </div>

                          <CashCell label="Entradas" value={session.entradas} className="hidden text-green-400 md:block" />
                          <CashCell label="Saídas" value={session.saidas} className="hidden text-red-400 md:block" />
                          <CashCell label="Saldo" value={session.saldo} className="hidden text-foreground md:block" />
                          <ChevronRight className="h-5 w-5 text-muted-foreground" />
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function CashCell({ label, value, className = "" }) {
  return (
    <div className={`min-w-0 text-center text-xs ${className}`}>
      <p className="text-muted-foreground">{label}</p>
      <p className="whitespace-nowrap font-bold tabular-nums">{formatCurrencyBRL(value)}</p>
    </div>
  );
}

function CashTooltip({ active = false, payload = [], label = "" } = {}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-48 rounded-xl border border-border bg-card p-3 text-xs shadow-2xl">
      <p className="mb-2 font-bold text-foreground">{label}</p>
      {payload.map((item) => (
        <div key={item.dataKey} className="mt-1 grid grid-cols-[1fr_auto] items-center gap-5">
          <span className={item.dataKey === "entradas" ? "text-green-400" : "text-red-400"}>{item.name}</span>
          <strong className="whitespace-nowrap tabular-nums text-foreground">{formatCurrencyBRL(item.value)}</strong>
        </div>
      ))}
    </div>
  );
}

function SummaryCard({ label, value, accent = "text-foreground" }) {
  return <div className="min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 break-words text-lg font-black tabular-nums sm:text-xl ${accent}`}>{value}</p></div>;
}
