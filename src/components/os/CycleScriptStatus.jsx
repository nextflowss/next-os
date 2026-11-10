import { CheckCircle2, Circle } from "lucide-react";
import { getCycleScriptApproval } from "@/services/producao/cycle-script-approval";

export default function CycleScriptStatus({ generations = [], cycle }) {
  const approval = getCycleScriptApproval(generations, cycle?.id, cycle?.cliente_id, cycle?.empresa_id);
  return <div className="space-y-3">
    <div className="rounded-xl border border-border bg-secondary/60 p-4">
      <p className="text-sm font-semibold">Pacote de roteiros</p>
      <p className="mt-1 text-xs text-muted-foreground">PDF e aprovação no Portal são opcionais. Use-os quando quiser centralizar a validação no Next OS; a tarefa de roteiro também pode ser concluída manualmente quando o roteiro foi tratado por WhatsApp ou fora do sistema.</p>
    </div>
    {approval.scripts.map((script) => {
      const approved = approval.approved.includes(script);
      const Icon = approved ? CheckCircle2 : Circle;
      return <div key={script.id} className="flex items-start gap-3 rounded-xl border border-border p-3">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div><p className="text-sm font-semibold">{script.titulos?.join(" · ") || "Pacote de roteiros"}</p>
          <p className="mt-1 text-xs text-muted-foreground">{approved ? "Aprovado pelo cliente" : script.aprovacao_cliente_status === "ajuste_solicitado" ? "Ajuste solicitado pelo cliente" : "Aguardando aprovação da versão atual"}</p>
        </div>
      </div>;
    })}
  </div>;
}