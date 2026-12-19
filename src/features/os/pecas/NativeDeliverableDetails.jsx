import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export default function NativeDeliverableDetails({ details, onClose, canReadHistory }) {
  return (
    <Dialog open={Boolean(details)} onOpenChange={(open) => { if (!open) onClose(); }}>
      {details ? (
        <DialogContent className="os-modal-panel max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-xl">
          <header className="min-w-0 space-y-2 pr-10">
            <DialogTitle className="break-words">{details.title}</DialogTitle>
            <DialogDescription>Dados do entregável. A edição e a descoberta de arquivos não estão disponíveis nesta consulta.</DialogDescription>
          </header>
          <dl className="grid min-w-0 grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            {[
              ["Status", details.status], ["Tema", details.topic], ["Cliente", details.client],
              ["Ciclo", details.cycle], ["Projeto", details.project], ["Canal", details.channel],
              ["Responsável", details.responsible], ["Prazo", details.dueDate],
              ["Publicação prevista", details.expectedPublication], ["Publicação registrada", details.actualPublication],
              ["Andamento do lote", details.progress],
            ].filter(([, value]) => value).map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {details.archived ? <p className="text-sm text-muted-foreground">Entregável arquivado.</p> : null}
          <p className="text-sm text-muted-foreground">{details.hasFileReference
            ? "Referência de arquivo registrada. A disponibilidade do arquivo não foi verificada."
            : "Sem referência confirmada de arquivo final."}</p>
          {canReadHistory && details.historyPath ? <Link to={details.historyPath} className="text-sm font-semibold text-next-cyan underline" onClick={onClose}>Ver histórico de roteiros do ciclo</Link> : null}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

