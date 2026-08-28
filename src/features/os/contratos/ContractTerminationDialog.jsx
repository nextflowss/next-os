import { useEffect, useState } from "react";
import { toast } from "sonner";
import { formatCurrencyBRL } from "@/lib/nextos";
import { applyContractTermination, previewContractTermination } from "@/services/contratos/terminate-contract";

export function ContractTerminationDialog({ contrato, produto, cliente, onClose, onSuccess }) {
  const [requestDate, setRequestDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    previewContractTermination(contrato, produto, requestDate).then((value) => { if (active) setPreview(value); }).catch((error) => toast.error(error?.message || "Falha no cálculo."));
    return () => { active = false; };
  }, [contrato, produto, requestDate]);

  async function submit() {
    if (!preview || busy) return;
    if (!window.confirm("Confirmar o encerramento deste contrato?")) return;
    setBusy(true);
    try {
      await applyContractTermination({ contract: contrato, product: produto, requestDate, reason });
      toast.success("Contrato encerrado e arquivado com seus fluxos operacionais.");
      await onSuccess?.();
      onClose();
    } catch (error) {
      toast.error(error?.message || "Não foi possível encerrar o contrato.");
    } finally { setBusy(false); }
  }

  return <div className="os-modal-overlay fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4" onClick={onClose}>
    <div className="mx-auto my-4 max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-6 touch-pan-y" onClick={(event) => event.stopPropagation()}>
      <h2 className="text-xl font-black">Encerrar contrato</h2>
      <p className="mt-1 text-sm text-muted-foreground">{cliente?.nome} · {contrato.nome_contrato}</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">Data da solicitação<input type="date" value={requestDate} onChange={(event) => setRequestDate(event.target.value)} className="mt-1 w-full rounded-xl border border-border bg-secondary px-3 py-2.5 text-sm text-foreground" /></label>
        <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-xs text-muted-foreground">Vigência final</p><p className="mt-1 font-semibold">{preview?.endDate ? preview.endDate.split("-").reverse().join("/") : "—"}</p></div>
      </div>
      <label className="mt-4 block text-xs text-muted-foreground">Motivo<textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} className="mt-1 w-full resize-none rounded-xl border border-border bg-secondary px-3 py-2.5 text-sm text-foreground" /></label>
      {preview ? <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-xs text-muted-foreground">Saldo proporcional restante</p><p className="mt-1 font-bold">{formatCurrencyBRL(preview.remainingBase)}</p></div>
        <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-xs text-muted-foreground">Multa</p><p className="mt-1 font-bold">{preview.eligible ? `${preview.penaltyPercent}% · ${formatCurrencyBRL(preview.penalty)}` : "Sem multa"}</p></div>
        <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-xs text-muted-foreground">Parcelas futuras</p><p className="mt-1 font-bold">{preview.futureAccounts.length}</p></div>
        <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-xs text-muted-foreground">Anteriores preservadas</p><p className="mt-1 font-bold">{preview.overdueAccounts.length}</p></div>
      </div> : <p className="mt-5 text-sm text-muted-foreground">Calculando...</p>}
      <p className="mt-3 text-xs text-muted-foreground">Ao confirmar, o contrato será encerrado e arquivado. Ciclos, projetos, tarefas, entregáveis e compromissos vinculados também serão arquivados; parcelas futuras em aberto serão canceladas. Valores já pagos e o histórico permanecem preservados. A multa de 30% é aplicada somente a assinaturas e projetos, sobre o saldo proporcional da data da solicitação até o fim da vigência.</p>
      <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={onClose} className="rounded-xl border border-border px-4 py-2.5 text-sm">Voltar</button><button type="button" onClick={() => void submit()} disabled={!preview || busy} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Processando..." : "Encerrar contrato"}</button></div>
    </div>
  </div>;
}
