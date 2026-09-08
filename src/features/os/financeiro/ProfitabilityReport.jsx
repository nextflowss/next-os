import { useMemo, useState } from "react";
import { BarChart3, TrendingUp } from "lucide-react";
import { formatCurrencyBRL } from "@/lib/nextos";
import { calculateProfitability, profitabilityTotals } from "./profitability";

const LABELS = { cliente: "Cliente", projeto: "Projeto", ciclo: "Ciclo" };

export function ProfitabilityReport({ items = [], clientes = [], projetos = [], ciclos = [], hasCashAccess = false }) {
  const [dimension, setDimension] = useState("cliente");
  const rows = useMemo(() => calculateProfitability(items, { dimension, hasCashAccess, clientes, projetos, ciclos }), [items, dimension, hasCashAccess, clientes, projetos, ciclos]);
  const totals = useMemo(() => profitabilityTotals(rows), [rows]);

  return (
    <section id="relatorio-rentabilidade" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-next-pink">Rentabilidade</p>
          <h2 className="mt-1 text-xl font-black">Rentabilidade por cliente, projeto ou ciclo</h2>
          <p className="mt-1 text-sm text-muted-foreground">Compara receitas realizadas com custos e saídas vinculadas ao mesmo contexto.</p>
        </div>
        <label className="min-w-44 text-xs text-muted-foreground">Agrupar por
          <select value={dimension} onChange={(event) => setDimension(event.target.value)} className="mt-1 w-full rounded-xl border border-border bg-secondary px-3 py-2 text-sm text-foreground">
            <option value="cliente">Cliente</option>
            <option value="projeto">Projeto</option>
            <option value="ciclo">Ciclo</option>
          </select>
        </label>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Receitas" value={formatCurrencyBRL(totals.receita)} />
        <Metric label="Custos / saídas" value={formatCurrencyBRL(totals.custos)} />
        <Metric label="Resultado" value={formatCurrencyBRL(totals.resultado)} accent={totals.resultado < 0 ? "text-red-400" : "text-green-400"} />
        <Metric label="Margem" value={`${totals.margem.toFixed(1)}%`} />
      </div>

      <div className="mt-5 overflow-x-auto rounded-xl border border-border">
        <table className="min-w-full text-sm">
          <thead><tr className="border-b border-border text-left text-[10px] uppercase tracking-widest text-muted-foreground"><th className="px-4 py-3">{LABELS[dimension]}</th><th className="px-4 py-3 text-right">Receita</th><th className="px-4 py-3 text-right">Custos</th><th className="px-4 py-3 text-right">Resultado</th><th className="px-4 py-3 text-right">Margem</th></tr></thead>
          <tbody>
            {rows.length ? rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-0">
                <td className="px-4 py-3"><div className="flex items-center gap-2"><BarChart3 className="h-4 w-4 text-next-cyan" /><div><p className="font-semibold">{row.label}</p><p className="text-[11px] text-muted-foreground">{row.movimentos} movimento(s)</p></div></div></td>
                <td className="px-4 py-3 text-right font-semibold text-green-400">{formatCurrencyBRL(row.receita)}</td>
                <td className="px-4 py-3 text-right font-semibold text-red-400">{formatCurrencyBRL(row.custos)}</td>
                <td className={`px-4 py-3 text-right font-bold ${row.resultado < 0 ? "text-red-400" : "text-foreground"}`}>{formatCurrencyBRL(row.resultado)}</td>
                <td className="px-4 py-3 text-right"><span className="inline-flex items-center gap-1"><TrendingUp className="h-3.5 w-3.5" />{row.margem.toFixed(1)}%</span></td>
              </tr>
            )) : <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">Ainda não há receitas e custos realizados suficientes para calcular rentabilidade.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">A rentabilidade depende do vínculo correto dos lançamentos ao cliente, projeto ou ciclo. Movimentos sem vínculo aparecem como não vinculados.</p>
    </section>
  );
}

function Metric({ label, value, accent = "text-foreground" }) {
  return <div className="min-w-0 rounded-xl border border-border bg-secondary/30 p-3 sm:p-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 break-words text-base font-black sm:text-lg ${accent}`}>{value}</p></div>;
}
