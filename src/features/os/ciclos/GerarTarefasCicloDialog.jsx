import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, FolderOpen, ListChecks, Loader2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { normalizeTaskTemplates } from "@/lib/nextos";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { driveService } from "@/services/drive/drive.service";
import { reconcileConfirmedBatch } from "@/services/access/operational-cache";

export function GerarTarefasCicloDialog({ ciclo, produto, onClose, onSuccess }) {
  const [assignments, setAssignments] = useState(() => ({
    planejamento: ciclo?.responsavel_id || "",
    gravacao: "",
    edicao: "",
    publicacao: ciclo?.responsavel_id || "",
  }));
  const [saving, setSaving] = useState(false);
  const [capability, setCapability] = useState("loading");
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [driveState, setDriveState] = useState("idle");
  const [driveError, setDriveError] = useState("");
  const startingRef = useRef(false);
  const threeStage = ciclo?.tipo_producao === "audiovisual" && ciclo?.modelo_tarefas === "tres_etapas_v1";
  useEffect(() => {
    let active = true;
    if (!threeStage) { setCapability("legacy"); return () => { active = false; }; }
    invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "three_stage_capability" })
      .then((value) => { if (active) setCapability(value?.enabled === true ? "enabled" : "disabled"); })
      .catch(() => { if (active) setCapability("disabled"); });
    return () => { active = false; };
  }, [threeStage]);
  const templates = useMemo(() => threeStage
    ? [{ ordem: 1, tipo: "planejamento", titulo: "Planejamento" }, { ordem: 2, tipo: "producao", titulo: "Produção" }, { ordem: 3, tipo: "entrega", titulo: "Entrega" }]
    : normalizeTaskTemplates(produto || 4), [produto, threeStage]);

  const prepareDrive = async () => {
    setDriveState("syncing");
    setDriveError("");
    try {
      if (!ciclo.driveFolderId || Number(ciclo.driveStructureVersion || 0) < 8 || ciclo.driveStructureStatus !== "ready") {
        await driveService.ensureClientStructure({
          clienteId: ciclo.cliente_id,
          cicloId: ciclo.id,
          mesReferencia: ciclo.mes_referencia,
        });
      }
      setDriveState("ready");
    } catch (caught) {
      setDriveState("error");
      setDriveError(caught?.message || "A estrutura do Drive ainda não ficou pronta.");
      toast.warning("As tarefas foram salvas. O Drive pode ser sincronizado novamente sem duplicar pastas.");
    }
  };

  const handleGenerate = async () => {
    if (startingRef.current || (threeStage && capability !== "enabled")) return;
    startingRef.current = true;
    setSaving(true);
    setError("");
    setStage("Salvando tarefas do ciclo...");
    try {
      const response = threeStage
        ? await invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "initialize_three_stage_cycle", cycleId: ciclo.id })
        : await invokeNextOSBackendFunction("initializeCycleTasks", {
        operation: "start_cycle",
        cycleId: ciclo.id,
        planningId: assignments.planejamento,
        recordingIds: assignments.gravacao ? [assignments.gravacao] : [],
        editingId: assignments.edicao,
        publishingId: assignments.publicacao,
      });
      const outcome = threeStage ? { ...response, ok: Array.isArray(response?.tasks) } : response;
      if (!outcome?.ok || !Array.isArray(outcome?.tasks)) {
        throw new Error("O servidor não confirmou a inicialização do ciclo.");
      }
      await Promise.all([
        reconcileConfirmedBatch("Tarefa", outcome.tasks),
        outcome.cycle ? reconcileConfirmedBatch("CicloMensal", [outcome.cycle]) : Promise.resolve(),
      ]);
      setResult(outcome);
      setStage("");
      await Promise.resolve(onSuccess?.(outcome));
      void prepareDrive();
    } catch (caught) {
      setError(caught?.message || "Não foi possível iniciar o ciclo. Tente novamente.");
    } finally {
      startingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={saving ? undefined : onClose}>
      <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-foreground">Iniciar ciclo</h2>
            <p className="mt-1 text-xs text-muted-foreground">Prepare o checklist operacional para começar a execução deste ciclo.</p>
          </div>
          {!saving ? <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button> : null}
        </div>

        {result ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-green-400" />
            <div>
              <p className="font-bold text-foreground">Ciclo pronto para execução</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {result.tasks.length} tarefas operacionais confirmadas no servidor
                {result.created > 0 ? ` · ${result.created} criada(s)` : " · nenhuma duplicação"}.
                Os materiais selecionados vão para edição e o arquivo final será enviado pelo entregável.
              </p>
            </div>
            <div className="rounded-xl border border-border bg-secondary/50 p-3 text-left text-xs">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                {driveState === "syncing" ? <Loader2 className="h-4 w-4 animate-spin text-next-cyan" /> : <FolderOpen className="h-4 w-4 text-next-cyan" />}
                Google Drive: {driveState === "syncing" ? "Preparando pastas..." : driveState === "ready" ? "Estrutura pronta" : "Sincronização pendente"}
              </div>
              {driveError ? <p className="mt-2 text-amber-400">{driveError}</p> : null}
              {driveState === "error" ? (
                <button type="button" className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 font-semibold text-foreground" onClick={() => void prepareDrive()}>
                  <RotateCcw className="h-3.5 w-3.5" /> Tentar sincronizar
                </button>
              ) : null}
            </div>
            <button type="button" onClick={onClose} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">Fechar</button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-xl border border-border bg-secondary p-4">
              <p className="text-sm font-semibold text-foreground">{ciclo.nome_ciclo}</p>
              <p className="mt-1 text-xs text-muted-foreground">Defina os responsáveis do ciclo. A mesma pessoa pode assumir mais de uma etapa.</p>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Etapas que serão criadas</p>
              <div className="space-y-2">
                {templates.map((template) => (
                  <div key={`${template.ordem}-${template.tipo}`} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground/80">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-secondary text-xs font-bold">{template.ordem}</span>
                    {template.titulo}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-secondary/40 p-4">
              <p className="text-sm font-semibold text-foreground">Responsáveis do ciclo</p>
              <div className="grid gap-3">
                <ResponsibleUserSelect resource="Tarefa" value={assignments.planejamento} onChange={(value) => setAssignments((current) => ({ ...current, planejamento: value }))} recommendedCategory="estrategia_marketing" required compact label="1 - Planejamento" />
                {!threeStage && <ResponsibleUserSelect resource="Tarefa" value={assignments.gravacao} onChange={(value) => setAssignments((current) => ({ ...current, gravacao: value }))} recommendedCategory="gravacao" required compact label="2 - Gravação" />}
                {!threeStage && <ResponsibleUserSelect resource="Tarefa" value={assignments.edicao} onChange={(value) => setAssignments((current) => ({ ...current, edicao: value }))} recommendedCategory="edicao" required compact label="3 - Edição" />}
                {!threeStage && <ResponsibleUserSelect resource="Tarefa" value={assignments.publicacao} onChange={(value) => setAssignments((current) => ({ ...current, publicacao: value }))} required compact label="4 - Publicação" />}
              </div>
              <p className="text-xs text-muted-foreground">{threeStage ? "As 3 tarefas usarão o responsável principal do ciclo, validado pelo servidor." : "As 7 tarefas serão distribuídas entre estes 4 papéis. A mesma pessoa pode assumir mais de uma etapa."}</p>
            </div>

            {threeStage && capability !== "enabled" ? <div role="status" className="text-xs text-amber-400">Modelo de 3 etapas indisponível nesta empresa/versão do servidor. Nenhuma tarefa será criada pelo fluxo antigo.</div> : null}
            {error ? <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-300">{error}<p className="mt-1 text-xs">Se houve uma interrupção, tentar novamente preserva as tarefas já criadas.</p></div> : null}
            {saving && stage ? <p role="status" className="text-xs text-next-cyan">{stage}</p> : null}
            <div className="flex justify-end gap-3">
              <button type="button" onClick={onClose} disabled={saving} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-muted-foreground disabled:opacity-50">Cancelar</button>
              <button type="button" onClick={() => void handleGenerate()} disabled={saving || (threeStage && capability !== "enabled") || !assignments.planejamento || (!threeStage && (!assignments.gravacao || !assignments.edicao || !assignments.publicacao))} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListChecks className="h-4 w-4" />}
                {saving ? "Iniciando..." : "Iniciar ciclo"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
