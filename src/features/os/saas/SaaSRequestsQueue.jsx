import { useEffect, useState } from "react";
import { CheckCircle2, Download, LifeBuoy, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { tenantService } from "@/services/tenants/tenant.service";

const LABELS = {
  aberto: "Aberto",
  em_andamento: "Em andamento",
  resolvido: "Resolvido",
  cancelado: "Cancelado",
};

function dateLabel(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString("pt-BR") : "—";
}

export function SaaSRequestsQueue() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [drafts, setDrafts] = useState({});

  const load = async () => {
    setLoading(true);
    try {
      const result = await tenantService.listRequests();
      setRequests(Array.isArray(result?.requests) ? result.requests : []);
    } catch (error) {
      toast.error(error?.message || "Não foi possível carregar os chamados SaaS.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const update = async (item, status) => {
    if (savingId) return;
    setSavingId(item.id);
    try {
      await tenantService.updateRequest(item.id, status, drafts[item.id] ?? item.resposta ?? "");
      toast.success(`Protocolo ${item.protocolo} atualizado.`);
      await load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível atualizar o protocolo.");
    } finally {
      setSavingId("");
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5" aria-label="Fila de suporte SaaS">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-foreground">Suporte e encerramentos</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Protocolos abertos pelos administradores dos workspaces.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-muted-foreground disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Atualizar
        </button>
      </div>

      {loading && requests.length === 0 ? (
        <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando protocolos...</div>
      ) : requests.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/15 bg-emerald-500/[0.04] p-4 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Nenhum chamado ou encerramento aberto.</div>
      ) : (
        <div className="space-y-3">
          {requests.slice(0, 30).map((item) => (
            <article key={item.id} className={`rounded-xl border p-4 ${item.tipo === "encerramento_workspace" ? "border-red-500/20 bg-red-500/[0.03]" : "border-border bg-background/40"}`}>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.tipo === "encerramento_workspace" ? <ShieldAlert className="h-4 w-4 text-red-300" /> : item.tipo === "exportacao_dados" ? <Download className="h-4 w-4 text-next-cyan" /> : <LifeBuoy className="h-4 w-4 text-next-cyan" />}
                    <strong className="text-sm text-foreground">{item.empresaNome}</strong>
                    <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold">{item.protocolo}</span>
                    <span className="text-[10px] uppercase text-muted-foreground">{item.tipo === "encerramento_workspace" ? "Encerramento" : item.tipo === "exportacao_dados" ? "Exportação integral" : "Suporte"}</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-foreground">{item.assunto || "Solicitação administrativa"}</p>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{item.mensagem}</p>
                  <p className="mt-2 text-[11px] text-muted-foreground">{item.solicitanteNome || item.solicitanteEmail} · {dateLabel(item.criadoEm)}</p>
                  <textarea
                    aria-label={`Resposta do protocolo ${item.protocolo}`}
                    value={drafts[item.id] ?? item.resposta ?? ""}
                    onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))}
                    rows={2}
                    maxLength={5000}
                    placeholder="Resposta para o cliente"
                    className="mt-3 w-full rounded-xl border border-border bg-background px-3 py-2 text-xs outline-none focus:border-next-cyan/50"
                  />
                </div>
                <div className="flex shrink-0 flex-wrap gap-2 lg:w-48 lg:flex-col">
                  <span className="rounded-lg border border-border px-2.5 py-1.5 text-center text-xs font-semibold text-muted-foreground">{LABELS[item.status] || item.status}</span>
                  {item.status === "aberto" ? <button type="button" onClick={() => void update(item, "em_andamento")} disabled={savingId === item.id} className="rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2 text-xs font-semibold text-amber-200 disabled:opacity-50">Em andamento</button> : null}
                  {item.status !== "resolvido" && item.status !== "cancelado" ? <button type="button" onClick={() => void update(item, "resolvido")} disabled={savingId === item.id} className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50">Resolver</button> : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default SaaSRequestsQueue;
