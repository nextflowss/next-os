import { Landmark, ShieldCheck } from "lucide-react";
import { formatCurrencyBRL } from "@/lib/nextos";
import { calculateManagerialBalance } from "./profitability";

export function BalanceSheetReport({ items = [], hasCashAccess = false }) {
  const balance = calculateManagerialBalance(items, { hasCashAccess });
  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start gap-3">
        <div className="rounded-xl border border-next-cyan/20 bg-next-cyan/10 p-2 text-next-cyan"><Landmark className="h-5 w-5" /></div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-next-cyan">Business</p>
          <h2 className="mt-1 text-xl font-black">Balanço patrimonial gerencial</h2>
          <p className="mt-1 text-sm text-muted-foreground">Posição financeira calculada a partir dos registros existentes no Next OS.</p>
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <BalanceBlock title="Ativo" total={balance.ativo_total} rows={[["Caixa / disponibilidades", balance.caixa], ["Contas a receber", balance.contas_receber]]} />
        <BalanceBlock title="Passivo" total={balance.passivo_total} rows={[["Contas a pagar", balance.contas_pagar]]} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/30 p-4">
        <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-next-cyan" /><div><p className="text-xs text-muted-foreground">Patrimônio líquido gerencial</p><p className="text-xs text-muted-foreground">Ativo menos passivo registrado</p></div></div>
        <p className={`text-xl font-black ${balance.patrimonio_liquido < 0 ? "text-red-400" : "text-foreground"}`}>{formatCurrencyBRL(balance.patrimonio_liquido)}</p>
      </div>
      <p className="mt-3 text-xs text-muted-foreground"><strong>Visão gerencial:</strong> este balanço considera o Caixa, contas a receber e contas a pagar cadastrados no Next OS. Não substitui o balanço contábil oficial, que pode incluir bancos externos, imobilizado, estoques, tributos, capital social e outras contas não registradas no sistema.</p>
    </section>
  );
}

function BalanceBlock({ title, total, rows }) {
  return <div className="overflow-hidden rounded-xl border border-border"><div className="flex items-center justify-between bg-secondary/50 px-4 py-3"><h3 className="font-bold">{title}</h3><strong>{formatCurrencyBRL(total)}</strong></div><div className="divide-y divide-border">{rows.map(([label, value]) => <div key={label} className="flex items-center justify-between gap-4 px-4 py-3 text-sm"><span className="text-muted-foreground">{label}</span><span className="font-semibold">{formatCurrencyBRL(value)}</span></div>)}</div></div>;
}
