// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ListChecks, X } from "lucide-react";
import { useGeneratePieceTasksMutation } from "@/hooks/next-os/useNextOS";
import { getPieceTaskGenerationState } from "@/services/producao/peca-task.service";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { useResponsibleDirectory } from "@/hooks/next-os/useNextOS";
import { isSelectableResponsible, recommendedCategoryForTaskType } from "@/lib/responsible-users";

const EMPTY_DIRECTORY = [];
const TYPE_LABELS = {
  briefing: "Briefing",
  planejamento: "Planejamento",
  roteiro: "Roteiro",
  gravacao: "Gravação",
  material_fotografico: "Material fotográfico",
  edicao: "Edição",
  producao: "Produção",
  revisao: "Revisão",
  aprovacao: "Aprovação",
  publicacao: "Publicação",
  trafego_pago: "Tráfego pago",
  programacao: "Programação",
  estrategia_marketing: "Estratégia de marketing",
  outro: "Outra etapa",
};

export function GerarTarefasPecaDialog({ peca, ciclo, cliente, tarefas = [], onClose, onSuccess }) {
  const [step, setStep] = useState("preview");
  const [result, setResult] = useState(null);
  const [assignmentsByType, setAssignmentsByType] = useState({});
  const generateMutation = useGeneratePieceTasksMutation();
  const generation = useMemo(() => getPieceTaskGenerationState(peca, tarefas), [peca, tarefas]);
  const directory = useResponsibleDirectory("Tarefa").data || EMPTY_DIRECTORY;
  const types = useMemo(() => [...new Set(generation.missingTemplates.map((template) => template.tipo))], [generation.missingTemplates]);

  useEffect(() => {
    setAssignmentsByType((current) => {
      const next = { ...current };
      for (const type of types) {
        const category = recommendedCategoryForTaskType(type);
        const candidates = directory.filter((profile) => isSelectableResponsible(profile, "Tarefa") && (!category || profile.categorias_responsabilidade?.includes(category)));
        const existingPieceOwner = candidates.find((profile) => profile.id === peca.responsavel_id);
        if (!next[type] || !directory.some((profile) => profile.id === next[type] && isSelectableResponsible(profile, "Tarefa"))) {
          next[type] = existingPieceOwner?.id || (candidates.length === 1 ? candidates[0].id : "");
        }
      }
      return next;
    });
  }, [directory, peca.responsavel_id, types]);

  const handleConfirm = async () => {
    setStep("saving");
    try {
      const generated = await generateMutation.mutateAsync({ peca, ciclo, cliente, assignmentsByType });
      setResult(generated);
      setStep("success");
      onSuccess?.(generated);
    } catch {
      setStep("preview");
    }
  };

  const missing = generation.missingTemplates;
  return (
    <div
      className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={step === "saving" ? undefined : onClose}
    >
      <div className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-black text-foreground">
            {generation.status === "partial" ? "Completar tarefas do entregável" : "Gerar tarefas do entregável"}
          </h2>
          {step !== "saving" ? (
            <button type="button" onClick={onClose} className="text-foreground/40 hover:text-foreground">
              <X className="h-5 w-5" />
            </button>
          ) : null}
        </div>

        {step === "success" ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <CheckCircle2 className="h-12 w-12 text-green-400" />
              <p className="text-lg font-bold text-foreground">Tarefas atualizadas</p>
              <p className="text-sm text-muted-foreground">
                {result?.created?.length || 0} tarefa(s) criada(s). As tarefas já vinculadas foram preservadas.
              </p>
            </div>
            <button type="button" onClick={onClose} className="w-full rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">Fechar</button>
          </div>
        ) : (
          <>
            <div className="mb-4 space-y-1 rounded-xl border border-border bg-secondary p-4">
              <p className="text-sm font-semibold text-foreground">{peca.nome_peca}</p>
              <p className="text-xs text-muted-foreground capitalize">Tipo: {peca.tipo_de_peca?.replaceAll("_", " ") || "—"}</p>
              <p className="text-xs text-muted-foreground">Ciclo: {ciclo?.nome_ciclo || "—"}</p>
              <p className="text-xs text-muted-foreground">{generation.existingCount}/{generation.total} tarefas já vinculadas</p>
            </div>

            <p className="mb-3 text-sm font-semibold text-foreground">
              {missing.length} {missing.length === 1 ? "tarefa ausente será criada" : "tarefas ausentes serão criadas"}:
            </p>
            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              {missing.map((template) => (
                <div key={`${template.id}:${template.tipo}`} className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-2.5">
                  <ListChecks className="h-4 w-4 shrink-0 text-next-cyan" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{template.titulo}</p>
                    <p className="text-xs capitalize text-muted-foreground">{template.tipo}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <p className="text-sm font-semibold text-foreground">Responsáveis por etapa</p>
                <p className="mt-1 text-xs text-muted-foreground">Você pode escolher pessoas diferentes para gravação, edição, revisão e publicação.</p>
              </div>
              {types.map((type) => (
                <ResponsibleUserSelect
                  key={type}
                  resource="Tarefa"
                  value={assignmentsByType[type] || ""}
                  onChange={(responsibleId) => setAssignmentsByType((current) => ({ ...current, [type]: responsibleId }))}
                  recommendedCategory={recommendedCategoryForTaskType(type)}
                  required
                  disabled={step === "saving"}
                  label={TYPE_LABELS[type] || type.replaceAll("_", " ")}
                />
              ))}
            </div>

            <p className="mt-3 text-xs text-muted-foreground">
              A deduplicação usa entregável, tipo e identificador estável do template.
            </p>
            {!peca.ciclo_mensal_id ? (
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-3 text-yellow-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <p className="text-xs">Este entregável não está vinculado a um ciclo mensal.</p>
              </div>
            ) : null}

            <div className="mt-5 flex gap-3">
              <button type="button" onClick={onClose} disabled={step === "saving"} className="flex-1 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60 disabled:opacity-50">Cancelar</button>
              <button
                type="button"
                onClick={() => void handleConfirm()}
                disabled={step === "saving" || missing.length === 0 || !peca.ciclo_mensal_id || types.some((type) => !assignmentsByType[type])}
                className="flex-1 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {step === "saving" ? "Gerando..." : generation.status === "partial" ? "Completar tarefas" : "Confirmar e gerar"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
