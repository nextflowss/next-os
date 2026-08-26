import { useMemo } from "react";
import { BarChart, Bar, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, ChevronRight, CircleDollarSign, LockKeyhole } from "lucide-react";
import { formatCurrencyBRL } from "@/lib/nextos";
import { buildCashChartData, buildDailyCashSessions, cashHistoryDays } from "./cashDashboard";

function formatDate(date) {
  const [year, month, day] = String(date || "").split("-");
  return year && month && day ? `${day}/${month}/${year}` : date;
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function CashDashboard({ items = [], onOpenSession }) {
  const sessions = useMemo(() => buildDailyCashSessions(items, { days: cashHistoryDays(items) }), [items]);
  const chartData = useMemo(() => buildCashChartData(sessions, 7), [sessions]);
  const current = sessions[0]?.movements.length ? sessions[0] : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Caixa de hoje" value={current?.status === "aberto" ? "Aberto" : "Não aberto"} accent={current?.status === "aberto" ? "text-green-400" : "text-muted-foreground"} />
        <SummaryCard label="Entradas de hoje" value={formatCurrencyBRL(current?.entradas || 0)} />
        <SummaryCard label="Saídas de hoje" value={formatCurrencyBRL(current?.saidas || 0)} />
        <SummaryCard label="Saldo do dia" value={formatCurrencyBRL(current?.saldo || 0)} accent={Number(current?.saldo || 0) < 0 ? "text-red-400" : "text-foreground"} />
      </div>

      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-next-cyan">Fluxo de Caixa</p>
            <h2 className="mt-1 text-lg font-black">Últimos 7 dias</h2>
            <p className="mt-1 text-xs text-muted-foreground">Entradas e saídas efetivamente registradas no Caixa.</p>
          </div>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.15} />
              <XAxis dataKey="date" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(value) => formatCompactCurrency(value)} />
              <Tooltip content={<CashTooltip />} cursor={false} />
              <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
              <Bar dataKey="entradas" name="Entradas" fill="#22c55e" radius={[8, 8, 0, 0]} maxBarSize={72}>
                <LabelList dataKey="entradas" position="top" formatter={(value) => Number(value || 0) > 0 ? formatCompactCurrency(value) : ""} fill="#22c55e" fontSize={11} fontWeight={800} />
              </Bar>
              <Bar dataKey="saidas" name="Saídas" fill="#ef4444" radius={[8, 8, 0, 0]} maxBarSize={72}>
                <LabelList dataKey="saidas" position="top" formatter={(value) => Number(value || 0) > 0 ? formatCompactCurrency(value) : ""} fill="#ef4444" fontSize={11} fontWeight={800} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section>
        <div className="mb-3">
          <h2 className="text-lg font-black">Caixas diários</h2>
          <p className="text-xs text-muted-foreground">O caixa abre no primeiro lançamento do dia e fecha às 23:59.</p>
        </div>
        <div className="space-y-3">
          {sessions.map((session) => {
            const hasMovements = session.movements.length > 0;
            return (
              <button
                key={session.date}
                type="button"
                onClick={() => onOpenSession?.(session)}
                className={`w-full overflow-hidden rounded-2xl border bg-card text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-cyan/40 ${hasMovements ? "border-border hover:border-next-cyan/30 hover:bg-foreground/[0.025]" : "border-border/70 hover:border-border"}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className={`rounded-xl border p-2 ${session.status === "aberto" ? "border-green-500/20 bg-green-500/10 text-green-400" : hasMovements ? "border-border bg-secondary text-muted-foreground" : "border-border/70 bg-secondary/40 text-muted-foreground/70"}`}>
                      {session.status === "aberto" ? <CircleDollarSign className="h-4 w-4" /> : <LockKeyhole className="h-4 w-4" />}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold">{hasMovements ? "Caixa " : "Dia "}{formatDate(session.date)}</h3>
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
                  <div className="flex items-center gap-5">
                    <div className="hidden min-w-[21rem] grid-cols-3 gap-4 text-center text-xs md:grid">
                      <div className="min-w-0"><p className="text-muted-foreground">Entradas</p><p className="whitespace-nowrap font-bold text-green-400">{formatCurrencyBRL(session.entradas)}</p></div>
                      <div className="min-w-0"><p className="text-muted-foreground">Saídas</p><p className="whitespace-nowrap font-bold text-red-400">{formatCurrencyBRL(session.saidas)}</p></div>
                      <div className="min-w-0"><p className="text-muted-foreground">Saldo</p><p className="whitespace-nowrap font-bold text-next-pink">{formatCurrencyBRL(session.saldo)}</p></div>
                    </div>
                    <ChevronRight className="h-5 w-5 text-muted-foreground" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function formatCompactCurrency(value) {
  const amount = Number(value || 0);
  if (Math.abs(amount) >= 1000) return `R$${(amount / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `R$${amount.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
}

function CashTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-44 rounded-xl border border-border bg-card/95 p-3 text-xs shadow-2xl backdrop-blur">
      <p className="mb-2 font-bold text-foreground">{label}</p>
      {payload.map((item) => (
        <div key={item.dataKey} className="mt-1 flex items-center justify-between gap-4">
          <span className={item.dataKey === "entradas" ? "text-green-400" : "text-red-400"}>{item.name}</span>
          <strong className="text-foreground">{formatCurrencyBRL(item.value)}</strong>
        </div>
      ))}
    </div>
  );
}

function SummaryCard({ label, value, accent = "text-foreground" }) {
  return <div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 text-xl font-black ${accent}`}>{value}</p></div>;
}
