import { useMemo } from "react";
import { BarChart, Bar, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, CircleDollarSign, LockKeyhole, UsersRound } from "lucide-react";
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

export function CashDashboard({ items = [] }) {
  const sessions = useMemo(() => buildDailyCashSessions(items, { days: cashHistoryDays(items) }), [items]);
  const chartData = useMemo(() => buildCashChartData(sessions, 7), [sessions]);
  const current = sessions[0];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Caixa de hoje" value={current?.status === "aberto" ? "Aberto" : "Fechado"} accent="text-green-400" />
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
              <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(value) => `R$${Math.round(Number(value || 0) / 1000)}k`} />
              <Tooltip formatter={(value) => formatCurrencyBRL(Number(value || 0))} />
              <Legend />
              <Bar dataKey="entradas" name="Entradas" fill="var(--next-cyan, #22d3ee)" radius={[6, 6, 0, 0]} />
              <Bar dataKey="saidas" name="Saídas" fill="var(--next-pink, #ec4899)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section>
        <div className="mb-3">
          <h2 className="text-lg font-black">Caixas diários</h2>
          <p className="text-xs text-muted-foreground">O caixa do dia abre automaticamente à 00:00. Ao mudar o dia, o caixa anterior passa a constar como fechado às 23:59.</p>
        </div>
        <div className="space-y-3">
          {sessions.map((session) => (
            <article key={session.date} className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className={`rounded-xl border p-2 ${session.status === "aberto" ? "border-green-500/20 bg-green-500/10 text-green-400" : "border-border bg-secondary text-muted-foreground"}`}>
                    {session.status === "aberto" ? <CircleDollarSign className="h-4 w-4" /> : <LockKeyhole className="h-4 w-4" />}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold">Caixa {formatDate(session.date)}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${session.status === "aberto" ? "border-green-500/20 bg-green-500/10 text-green-400" : "border-border bg-muted text-muted-foreground"}`}>{session.status}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><CalendarClock className="h-3 w-3" /> Abertura {formatDateTime(session.openedAt)}</span>
                      {session.closedAt ? <span>Fechamento {formatDateTime(session.closedAt)}</span> : <span>Fechamento automático às 23:59</span>}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4 text-right text-xs">
                  <div><p className="text-muted-foreground">Entradas</p><p className="font-bold text-green-400">{formatCurrencyBRL(session.entradas)}</p></div>
                  <div><p className="text-muted-foreground">Saídas</p><p className="font-bold text-red-400">{formatCurrencyBRL(session.saidas)}</p></div>
                  <div><p className="text-muted-foreground">Saldo</p><p className="font-bold">{formatCurrencyBRL(session.saldo)}</p></div>
                </div>
              </div>

              {session.movements.length === 0 ? (
                <div className="px-4 py-5 text-sm text-muted-foreground">Não houve movimentação neste dia.</div>
              ) : (
                <div className="divide-y divide-border">
                  {session.movements.map((movement) => (
                    <div key={movement.id} className="grid gap-2 px-4 py-3 text-sm md:grid-cols-[1fr_auto_auto] md:items-center">
                      <div>
                        <p className="font-semibold">{movement.registro_financeiro || "Movimento de caixa"}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{movement.favorecido || movement.descricao || movement.origem_lancamento || "—"}</p>
                      </div>
                      <div className="text-xs text-muted-foreground md:text-right">
                        <p>{movement.lancado_por_nome || movement.created_by || "Usuário não registrado"}</p>
                        <p>{formatDateTime(movement.created_date || movement.updated_date)}</p>
                      </div>
                      <p className={`font-bold md:min-w-28 md:text-right ${movement.tipo_movimento === "entrada" ? "text-green-400" : "text-red-400"}`}>
                        {movement.tipo_movimento === "entrada" ? "+" : "-"} {formatCurrencyBRL(movement.total_previsto || 0)}
                      </p>
                    </div>
                  ))}
                  {session.users.length ? (
                    <div className="flex flex-wrap items-center gap-2 bg-secondary/30 px-4 py-2 text-[11px] text-muted-foreground">
                      <UsersRound className="h-3.5 w-3.5" /> Usuários com lançamentos: {session.users.join(", ")}
                    </div>
                  ) : null}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function SummaryCard({ label, value, accent = "text-foreground" }) {
  return <div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 text-xl font-black ${accent}`}>{value}</p></div>;
}
