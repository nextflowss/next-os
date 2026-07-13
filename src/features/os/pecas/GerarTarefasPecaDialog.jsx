// @ts-nocheck
import { useState, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { criarTarefa } from "@/commands/producao/tarefa.commands";
import { X, CheckCircle2, AlertTriangle, ListChecks } from "lucide-react";
import { unwrapCommandResult } from "@/services/core/command-result";

const TEMPLATES = {
  video: [
    { titulo: "Definir tema", tipo: "planejamento" },
    { titulo: "Criar roteiro", tipo: "roteiro" },
    { titulo: "Gravar ou separar material", tipo: "gravacao" },
    { titulo: "Editar vídeo", tipo: "edicao" },
    { titulo: "Criar capa", tipo: "outro" },
    { titulo: "Criar legenda", tipo: "outro" },
    { titulo: "Enviar para revisão", tipo: "revisao" },
    { titulo: "Enviar para aprovação", tipo: "aprovacao" },
    { titulo: "Publicar ou finalizar", tipo: "publicacao" },
  ],
  card: [
    { titulo: "Definir tema", tipo: "planejamento" },
    { titulo: "Criar texto principal", tipo: "roteiro" },
    { titulo: "Criar design", tipo: "producao" },
    { titulo: "Revisar arte", tipo: "revisao" },
    { titulo: "Enviar para aprovação", tipo: "aprovacao" },
    { titulo: "Publicar ou finalizar", tipo: "publicacao" },
  ],
  story: [
    { titulo: "Definir mensagem", tipo: "planejamento" },
    { titulo: "Criar layout", tipo: "producao" },
    { titulo: "Revisar", tipo: "revisao" },
    { titulo: "Publicar", tipo: "publicacao" },
  ],
};

function getTemplateForPeca(tipo_de_peca) {
  const t = tipo_de_peca || "";
  if (t === "reels" || t === "video_curto") return TEMPLATES.video;
  if (t === "carrossel" || t === "arte_estatica" || t === "capa" || t === "thumbnail") return TEMPLATES.card;
  if (t === "stories") return TEMPLATES.story;
  return TEMPLATES.video; // fallback
}

export function GerarTarefasPecaDialog({ peca, ciclo, cliente, onClose, onSuccess }) {
  const [step, setStep] = useState("preview"); // "preview" | "saving" | "success"
  const [created, setCreated] = useState(0);
  const [skipped, setSkipped] = useState(0);

  const templates = useMemo(() => getTemplateForPeca(peca?.tipo_de_peca), [peca]);

  const handleConfirm = async () => {
    setStep("saving");
    try {
      // Busca tarefas já existentes para este ciclo com produto = peca.nome_peca
      const existing = await base44.entities.Tarefa.filter({ ciclo_mensal_id: peca.ciclo_mensal_id });
      const existingTitles = new Set(
        existing
          .filter((t) => t.produto === peca.nome_peca)
          .map((t) => t.titulo)
      );

      const toCreate = templates.filter((tmpl) => !existingTitles.has(tmpl.titulo));
      const skippedCount = templates.length - toCreate.length;

      for (let i = 0; i < toCreate.length; i++) {
        const tmpl = toCreate[i];
        unwrapCommandResult(await criarTarefa({
          titulo: tmpl.titulo,
          tipo: tmpl.tipo,
          ciclo_mensal_id: peca.ciclo_mensal_id || "",
          cliente_id: peca.cliente_id || ciclo?.cliente_id || "",
          produto: peca.nome_peca,
          responsavel: peca.responsavel || cliente?.responsavel_interno || "",
          prazo: peca.prazo || ciclo?.prazo_do_mes || "",
          status: "pendente",
          prioridade: "normal",
          concluida: false,
          ordem: i + 1 + skippedCount,
        }));
      }

      setCreated(toCreate.length);
      setSkipped(skippedCount);
      setStep("success");
      if (onSuccess) onSuccess();
    } catch (err) {
      window.alert(err.message || "Erro ao gerar tarefas.");
      setStep("preview");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={step === "saving" ? undefined : onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-black text-foreground">Gerar tarefas da peça</h2>
          {step !== "saving" && (
            <button onClick={onClose} className="text-foreground/40 hover:text-foreground">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* SUCCESS */}
        {step === "success" && (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <CheckCircle2 className="h-12 w-12 text-green-400" />
              <p className="text-lg font-bold text-foreground">Tarefas geradas!</p>
              <p className="text-sm text-muted-foreground">
                {created} {created === 1 ? "tarefa criada" : "tarefas criadas"}.
                {skipped > 0 && ` ${skipped} já existia${skipped > 1 ? "m" : ""} e foi${skipped > 1 ? "ram" : ""} mantida${skipped > 1 ? "s" : ""}.`}
              </p>
            </div>
            <button onClick={onClose} className="w-full rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">
              Fechar
            </button>
          </div>
        )}

        {/* PREVIEW / SAVING */}
        {(step === "preview" || step === "saving") && (
          <>
            {/* Peca info */}
            <div className="mb-4 rounded-xl border border-border bg-secondary p-4 space-y-1">
              <p className="text-sm font-semibold text-foreground">{peca.nome_peca}</p>
              <p className="text-xs text-muted-foreground capitalize">Tipo: {peca.tipo_de_peca?.replaceAll("_", " ") || "—"}</p>
              <p className="text-xs text-muted-foreground">Ciclo: {ciclo?.nome_ciclo || "—"}</p>
              <p className="text-xs text-muted-foreground">Prazo: {peca.prazo || ciclo?.prazo_do_mes || "—"}</p>
            </div>

            <p className="mb-3 text-sm font-semibold text-foreground">{templates.length} tarefas serão criadas:</p>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {templates.map((tmpl, idx) => (
                <div key={idx} className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-2.5">
                  <ListChecks className="h-4 w-4 shrink-0 text-next-cyan" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground">{tmpl.titulo}</p>
                    <p className="text-xs text-muted-foreground capitalize">{tmpl.tipo}</p>
                  </div>
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">pendente</span>
                </div>
              ))}
            </div>

            <p className="mt-3 text-xs text-muted-foreground">Tarefas com mesmo título já vinculadas a esta peça não serão duplicadas.</p>

            {!peca.ciclo_mensal_id && (
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-3 text-yellow-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <p className="text-xs">Esta peça não está vinculada a um ciclo mensal.</p>
              </div>
            )}

            <div className="mt-5 flex gap-3">
              <button onClick={onClose} disabled={step === "saving"} className="flex-1 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60 disabled:opacity-50">
                Cancelar
              </button>
              <button
                onClick={() => void handleConfirm()}
                disabled={step === "saving"}
                className="flex-1 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {step === "saving" ? "Gerando..." : "Confirmar e gerar"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
