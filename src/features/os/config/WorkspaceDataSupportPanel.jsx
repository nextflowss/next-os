import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, LifeBuoy, Loader2, Power } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { buildWorkspaceExport, downloadWorkspaceExport, workspaceSaaSService } from "@/services/saas/workspace-saas.service";

const STATUS_LABELS = {
  aberto: "Aberto",
  em_andamento: "Em andamento",
  resolvido: "Resolvido",
  cancelado: "Cancelado",
};

function dateLabel(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString("pt-BR") : "—";
}

export function WorkspaceDataSupportPanel() {
  const { isAdmin, empresaId, empresaNome } = useAuth();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [sending, setSending] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [closureReason, setClosureReason] = useState("");
  const [closureConfirmation, setClosureConfirmation] = useState("");

  const expectedConfirmation = useMemo(() => `ENCERRAR ${empresaNome || ""}`, [empresaNome]);

  const load = async () => {
    if (!isAdmin) return;
    setLoading(true);
    try { setRequests(await workspaceSaaSService.listRequests()); }
    catch (error) { toast.error(error?.message || "Não foi possível carregar os protocolos."); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, [isAdmin, empresaId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isAdmin) return null;

  const exportData = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const payload = await buildWorkspaceExport({ empresaId, empresaNome });
      downloadWorkspaceExport(payload, empresaNome);
      if (payload.scope.complete) {
        toast.success("Exportação concluída.");
      } else {
        const issues = [
          ...(payload.scope.potentiallyTruncated || []),
          ...(payload.scope.resourcesUnavailable || []),
        ];
        const result = await workspaceSaaSService.createRequest({
          tipo: "exportacao_dados",
          mensagem: `A exportação self-service não pôde ser concluída integralmente. Recursos afetados: ${[...new Set(issues)].join(", ") || "não identificado"}. Solicito a exportação integral do workspace.`,
        }).catch(() => null);
        if (result?.request?.protocolo) {
          toast.warning(`Exportação parcial gerada. Exportação integral solicitada no protocolo ${result.request.protocolo}.`);
          await load();
        } else {
          toast.warning("Exportação parcial gerada. Abra um chamado para solicitar a exportação integral.");
        }
      }
    } catch (error) {
      toast.error(error?.message || "Não foi possível exportar os dados.");
    } finally {
      setExporting(false);
    }
  };

  const submitSupport = async (event) => {
    event.preventDefault();
    if (sending) return;
    setSending("support");
    try {
      const result = await workspaceSaaSService.createRequest({ tipo: "suporte", assunto: subject, mensagem: message });
      if (!result.request?.protocolo) throw new Error("O protocolo não foi confirmado.");
      toast.success(`Chamado ${result.request.protocolo} aberto.`);
      setSubject("");
      setMessage("");
      await load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível abrir o chamado.");
    } finally {
      setSending("");
    }
  };

  const requestClosure = async (event) => {
    event.preventDefault();
    if (sending) return;
    setSending("closure");
    try {
      const result = await workspaceSaaSService.createRequest({
        tipo: "encerramento_workspace",
        mensagem: closureReason || "Solicito o encerramento do workspace e da operação SaaS.",
        confirmation: closureConfirmation,
      });
      if (!result.request?.protocolo) throw new Error("O protocolo não foi confirmado.");
      toast.success(result.alreadyOpen
        ? `Já existe um pedido aberto: ${result.request.protocolo}.`
        : `Pedido de encerramento ${result.request.protocolo} registrado.`);
      setClosureReason("");
      setClosureConfirmation("");
      await load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível solicitar o encerramento.");
    } finally {
      setSending("");
    }
  };

  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6" aria-label="Dados, suporte e encerramento">
      <div>
        <h2 className="text-lg font-black text-foreground">Dados, suporte e encerramento</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">Portabilidade dos dados do workspace, atendimento e solicitações administrativas.</p>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-background/40 p-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-next-cyan/10 text-next-cyan"><Download className="h-4 w-4" /></div>
          <p className="mt-3 text-sm font-bold text-foreground">Exportar meus dados</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Gera um arquivo JSON paginado com os dados portáveis deste workspace. Credenciais e tokens de integração não são incluídos.</p>
          <button type="button" onClick={() => void exportData()} disabled={exporting} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-next-cyan/25 bg-next-cyan/10 px-3 py-2 text-xs font-bold text-next-cyan disabled:opacity-50">
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {exporting ? "Preparando..." : "Baixar exportação"}
          </button>
        </div>

        <form onSubmit={submitSupport} className="rounded-xl border border-border bg-background/40 p-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-next-pink/10 text-next-pink"><LifeBuoy className="h-4 w-4" /></div>
          <p className="mt-3 text-sm font-bold text-foreground">Abrir suporte</p>
          <input aria-label="Assunto do suporte" value={subject} onChange={(event) => setSubject(event.target.value)} required minLength={3} maxLength={180} placeholder="Assunto" className="mt-3 h-10 w-full rounded-xl border border-border bg-background px-3 text-xs outline-none focus:border-next-pink/50" />
          <textarea aria-label="Descrição do suporte" value={message} onChange={(event) => setMessage(event.target.value)} required minLength={5} maxLength={5000} rows={3} placeholder="Descreva o que precisa" className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-xs outline-none focus:border-next-pink/50" />
          <button disabled={sending === "support"} className="mt-2 inline-flex items-center gap-2 rounded-xl bg-next-pink px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
            {sending === "support" ? <Loader2 className="h-4 w-4 animate-spin" /> : <LifeBuoy className="h-4 w-4" />} Abrir chamado
          </button>
        </form>

        <form onSubmit={requestClosure} className="rounded-xl border border-red-500/20 bg-red-500/[0.04] p-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-500/10 text-red-300"><Power className="h-4 w-4" /></div>
          <p className="mt-3 text-sm font-bold text-foreground">Solicitar encerramento</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Não apaga dados automaticamente. A plataforma analisa o pedido e mantém o protocolo e o histórico.</p>
          <textarea aria-label="Motivo do encerramento" value={closureReason} onChange={(event) => setClosureReason(event.target.value)} rows={2} maxLength={5000} placeholder="Motivo (opcional)" className="mt-3 w-full rounded-xl border border-border bg-background px-3 py-2 text-xs outline-none focus:border-red-400/50" />
          <p className="mt-2 text-[11px] text-red-200">Digite <strong>{expectedConfirmation}</strong></p>
          <input aria-label="Confirmação de encerramento" value={closureConfirmation} onChange={(event) => setClosureConfirmation(event.target.value)} required placeholder={expectedConfirmation} className="mt-1 h-10 w-full rounded-xl border border-red-500/20 bg-background px-3 text-xs outline-none focus:border-red-400/60" />
          <button disabled={sending === "closure" || closureConfirmation !== expectedConfirmation} className="mt-2 inline-flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-bold text-red-200 disabled:opacity-40">
            {sending === "closure" ? <Loader2 className="h-4 w-4 animate-spin" /> : <AlertTriangle className="h-4 w-4" />} Solicitar encerramento
          </button>
        </form>
      </div>

      <div className="mt-5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Meus protocolos</p>
          <button type="button" onClick={() => void load()} className="text-xs font-semibold text-next-cyan">Atualizar</button>
        </div>
        {loading ? <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...</div> : requests.length ? (
          <div className="mt-3 space-y-2">
            {requests.slice(0, 8).map((item) => (
              <div key={item.id || item.protocolo} className="rounded-xl border border-border bg-background/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {item.status === "resolvido" ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <LifeBuoy className="h-4 w-4 text-next-cyan" />}
                    <strong className="text-xs text-foreground">{item.protocolo}</strong>
                    <span className="text-[10px] uppercase text-muted-foreground">{item.tipo === "encerramento_workspace" ? "Encerramento" : item.tipo === "exportacao_dados" ? "Exportação integral" : "Suporte"}</span>
                  </div>
                  <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">{STATUS_LABELS[item.status] || item.status}</span>
                </div>
                <p className="mt-2 text-xs font-semibold text-foreground">{item.assunto || "Solicitação administrativa"}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{dateLabel(item.criado_em)}</p>
                {item.resposta ? <p className="mt-2 rounded-lg border border-emerald-500/15 bg-emerald-500/[0.04] p-2 text-xs leading-5 text-emerald-100">{item.resposta}</p> : null}
              </div>
            ))}
          </div>
        ) : <p className="mt-3 text-xs text-muted-foreground">Nenhum protocolo aberto.</p>}
      </div>
    </section>
  );
}

export default WorkspaceDataSupportPanel;
