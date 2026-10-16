import { useState } from "react";
import { Activity, RefreshCw, Trash2 } from "lucide-react";
import { clearPerformanceMetrics, getPerformanceMetrics } from "@/services/diagnostics/performance-metrics.service";

const KIND_LABELS = { screen: "Carregamento de tela", gateway: "Gateway Base44", sync: "Sincronização" };
const LABELS = {
  "tarefas.primeiros_dados": "Tarefas · primeiros dados",
  "tarefas.referencias": "Tarefas · dados complementares",
  "ciclos.primeiros_dados": "Ciclos · primeiros dados",
  "ciclos.referencias": "Ciclos · dados complementares",
  "producao.recalculate_from_task": "Produção · recálculo de tarefa",
  "producao.recalculate_piece": "Produção · recálculo de entregável",
  "producao.recalculate_cycle": "Produção · recálculo de ciclo",
  "producao.recalculate_cycle_graph": "Produção · recálculo completo do ciclo",
};
function duration(ms) {
  return ms >= 1000 ? (ms / 1000).toFixed(1).replace(".", ",") + " s" : Math.round(ms) + " ms";
}

export function PerformanceMetricsPanel() {
  const [metrics, setMetrics] = useState(() => getPerformanceMetrics());
  const reload = () => setMetrics(getPerformanceMetrics());
  const clear = () => { clearPerformanceMetrics(); reload(); };
  const { rows, totals } = metrics;

  return (
    <section aria-label="Desempenho da sessão" className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
            <Activity className="h-4 w-4 text-next-cyan" /> Desempenho da sessão
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Medições deste navegador, neste acesso, em até 24h. Não inclui outros dispositivos e não envia métricas adicionais ao servidor.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={reload} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-foreground">
            <RefreshCw className="h-3.5 w-3.5" /> Atualizar métricas
          </button>
          <button type="button" onClick={clear} disabled={!rows.length} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground disabled:opacity-40">
            <Trash2 className="h-3.5 w-3.5" /> Limpar medições
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[
          ["Chamadas do gateway", totals.requests],
          ["Respostas 429 observadas", totals.rateLimits],
          ["Retentativas no gateway", totals.retries],
          ["Operações com falha", totals.errors],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-border bg-background/50 p-3">
            <p className="text-[11px] text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-foreground">{value}</p>
          </div>
        ))}
      </div>
      {rows.length ? (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-secondary/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Operação</th>
                <th className="px-3 py-2.5 text-right font-semibold">Amostras</th>
                <th className="px-3 py-2.5 text-right font-semibold">p50</th>
                <th className="px-3 py-2.5 text-right font-semibold">p95</th>
                <th className="px-3 py-2.5 text-right font-semibold">Falhas</th>
                <th className="px-3 py-2.5 text-right font-semibold">429</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.kind + ":" + row.operation} className="border-t border-border">
                  <td className="px-3 py-2.5 text-foreground">
                    <span className="block font-medium">{LABELS[row.operation] || row.operation}</span>
                    <span className="text-[10px] text-muted-foreground">{KIND_LABELS[row.kind]}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{row.count}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{duration(row.p50)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{duration(row.p95)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{row.errors}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{row.rateLimits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          Ainda não há medições neste acesso. Navegue por Tarefas ou Ciclos, depois volte e toque em “Atualizar métricas”.
        </p>
      )}
      <p className="text-[11px] leading-5 text-muted-foreground">
        p50: metade das medições foi igual ou mais rápida. p95: 95% foi igual ou mais rápida. Amostras são limitadas às 70 medições mais recentes de cada operação; totais contam toda a sessão. As chamadas contabilizadas são operações do gateway, não todas as solicitações HTTP do aplicativo.
      </p>
    </section>
  );
}
