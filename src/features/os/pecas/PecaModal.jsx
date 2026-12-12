import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, CalendarDays, ExternalLink, MessageSquareWarning, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { Controller, useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@/components/ui/alert-dialog";
import { getPecaDefaultValues, PECA_STATUS_OPTIONS, pecaFormSchema } from "@/features/os/pecas/peca.schema";
import { claimDriveAutoSetupAttempt } from "@/features/os/pecas/driveAutoSetup";
import { useDeletePecaMutation, useResponsibleDirectory, useResumePieceAutomaticStatusMutation, useSavePecaMutation } from "@/hooks/next-os/useNextOS";
import { GerarConteudoIAModal } from "@/features/os/pecas/GerarConteudoIAModal";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { DriveUploadButton } from "@/components/os/DriveUploadButton";
import { PhotoAlbumLink, photoAlbumHref } from "@/features/os/pecas/PhotoAlbumLink";
import { useEnsureDriveStructureMutation } from "@/hooks/next-os/useNextOS";
import { getClientFixedAssetsFolder, getCycleDeliverableDestinationFolder, getCycleSelectionFolder, getProjectDeliverablesFolder, getProjectMaterialsFolder, getProjectRawVideoFolder, getProjectRawImagesFolder, resolveDriveUploadTarget, sameDriveFolder } from "@/services/drive/driveFolders";
import { useAuth } from "@/lib/AuthContext";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { formatDateBR } from "@/lib/date-format";
import { SocialPublishPanel } from "@/features/os/pecas/SocialPublishPanel";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { GerarTarefasPecaDialog } from "@/features/os/pecas/GerarTarefasPecaDialog";
import { getPieceTaskGenerationState } from "@/services/producao/peca-task.service";
import { isMultiFilePieceFormat, PIECE_FORMAT_OPTIONS, pieceFormatLabel, renameStandardPieceForFormat } from "@/services/producao/piece-format.service";
import { reconcilePieceTasksAfterFormatChange } from "@/commands/producao/tarefa.commands";
import { atualizarPeca } from "@/commands/producao/peca.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { toast } from "sonner";
import { clientDisplayName } from "@/lib/client-display";

/** @typedef {import("zod").input<typeof pecaFormSchema> & { comentario_cliente?: string, prompt_ia?: string }} PecaFormValues */

const editableControlClassName = `${formControlClassName} border-border bg-background hover:border-next-pink/30 dark:border-white/20 dark:bg-[#0a0a0a] dark:hover:border-white/30 focus:ring-1 focus:ring-next-pink/20`;
const SCRIPTABLE_PIECE_TYPES = new Set(["video_curto", "reels", "storytelling", "criativo_campanha", "video_institucional", "stories"]);

function PrettyDateInput({ value, registration, ariaLabel }) {
    const displayValue = value ? formatDateBR(value) : "Selecionar";
    return (
      <div className="relative flex h-11 w-full min-w-0 items-center gap-2 overflow-hidden rounded-xl border border-border bg-background px-3 text-foreground transition-colors hover:border-next-pink/30 focus-within:border-next-pink/50 focus-within:ring-1 focus-within:ring-next-pink/20 dark:border-white/20 dark:bg-[#0a0a0a] dark:hover:border-white/30">
        <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className={`min-w-0 flex-1 truncate text-center text-[13px] font-medium sm:text-sm ${value ? "text-foreground" : "text-muted-foreground"}`}>{displayValue}</span>
        <input
          type="date"
          {...registration}
          aria-label={ariaLabel}
          onClick={(event) => {
            try {
              event.currentTarget.showPicker?.();
            } catch {
              event.currentTarget.focus();
            }
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    );
}
const TASK_TYPE_LABELS = {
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
const TASK_STATUS_LABELS = {
    pendente: "Pendente",
    em_andamento: "Em andamento",
    concluida: "Concluída",
    cancelada: "Cancelada",
};

function taskResponsibleNames(task, directory = []) {
    const ids = Array.isArray(task?.responsaveis_ids) && task.responsaveis_ids.length
        ? task.responsaveis_ids
        : [task?.responsavel_id].filter(Boolean);
    const names = ids.map((id) => directory.find((profile) => profile.id === id)?.nome || String(id)).filter(Boolean);
    if (names.length) return [...new Set(names)];
    return task?.responsavel ? [String(task.responsavel)] : [];
}

export function PecaModal({ open, onOpenChange, peca, ciclos, projetos = [], clientes, contratos = [], catalogo = [], tarefas = [] }) {
    const { canPerform, empresaId } = useAuth();
    const activePieceRef = useRef(peca?.id);
    activePieceRef.current = peca?.id;
    const queryClient = useQueryClient();
    const canSave = canPerform(peca?.id ? "update" : "create", "PecaConteudo");
    const canArchive = canPerform("archive", "PecaConteudo");
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [iaModalOpen, setIaModalOpen] = useState(false);
    const [tasksDialogOpen, setTasksDialogOpen] = useState(false);
    const [formatDialogOpen, setFormatDialogOpen] = useState(false);
    const [pendingFormat, setPendingFormat] = useState("");
    const [externalRoteiroUrl, setExternalRoteiroUrl] = useState(peca?.roteiro_drive_url || "");
    const [linkingExternalRoteiro, setLinkingExternalRoteiro] = useState(false);
    const [syncedCycle, setSyncedCycle] = useState(null);
    const [syncedProject, setSyncedProject] = useState(null);
    const [syncedCliente, setSyncedCliente] = useState(null);
    const autoDriveSyncRef = useRef(new Set());
    const [driveSyncProblem, setDriveSyncProblem] = useState(null);
    const savePeca = useSavePecaMutation();
    const taskResponsibleDirectory = useResponsibleDirectory("Tarefa").data || [];
    const deletePeca = useDeletePecaMutation();
    const resumeAutomaticStatus = useResumePieceAutomaticStatusMutation();
    const ensureDrive = useEnsureDriveStructureMutation();
    const { control, register, handleSubmit, reset, watch, setValue, formState: { errors, dirtyFields }, } = useForm({
        resolver: zodResolver(pecaFormSchema),
        defaultValues: getPecaDefaultValues(peca),
    });
    const watchFormValue = /** @type {import("react-hook-form").UseFormWatch<PecaFormValues>} */ (watch);
    const setFormValue = /** @type {import("react-hook-form").UseFormSetValue<PecaFormValues>} */ (setValue);
    // Depênda apenas do id para evitar reset indevido por re-render com o mesmo objeto
    useEffect(() => {
        reset(getPecaDefaultValues(peca));
        setExternalRoteiroUrl(peca?.roteiro_drive_url || "");
    }, [peca?.id, peca?.data_publicacao_prevista, peca?.roteiro_drive_url, reset]); // eslint-disable-line react-hooks/exhaustive-deps
    const cicloId = watch("ciclo_mensal_id");
    const projetoId = watch("projeto_id");
    const clienteId = watch("cliente_id");
    const selectedCycle = useMemo(() => ciclos.find((item) => item.id === cicloId) ?? null, [ciclos, cicloId]);
    const selectedProject = useMemo(() => projetos.find((item) => item.id === projetoId) ?? null, [projetos, projetoId]);
    const selectedCliente = useMemo(() => clientes.find((item) => item.id === (clienteId || selectedCycle?.cliente_id || selectedProject?.cliente_id)) ?? null, [clientes, clienteId, selectedCycle, selectedProject]);
    const effectiveCliente = syncedCliente?.id === selectedCliente?.id ? { ...selectedCliente, ...syncedCliente } : selectedCliente;
    const effectiveCycle = syncedCycle?.id === selectedCycle?.id ? { ...selectedCycle, ...syncedCycle } : selectedCycle;
    const effectiveProject = syncedProject?.id === selectedProject?.id ? { ...selectedProject, ...syncedProject } : selectedProject;
    const pieceDriveContext = {
        ...peca,
        status_da_peca: watch("status_da_peca"),
        tipo_de_peca: watch("tipo_de_peca"),
    };
    const projectContext = Boolean(effectiveProject?.id && !effectiveCycle?.id);
    const fixedAssetsFolder = getClientFixedAssetsFolder(effectiveCliente || {});
    const selectionFolder = projectContext ? getProjectMaterialsFolder(effectiveProject || {}) : getCycleSelectionFolder(effectiveCycle || {});
    const finalDeliverablesFolder = projectContext ? getProjectDeliverablesFolder(effectiveProject || {}) : getCycleDeliverableDestinationFolder(pieceDriveContext, effectiveCycle || {});
    const currentUploadTarget = resolveDriveUploadTarget(finalDeliverablesFolder.folderId, effectiveCycle || {}, effectiveCliente || {}, effectiveProject || {});
    const driveSetupKey = selectedCliente?.id && (selectedCycle?.id || selectedProject?.id)
        ? `${selectedCliente.id}:${selectedCycle?.id ? "cycle" : "project"}:${selectedCycle?.id || selectedProject?.id}:v${projectContext ? 9 : 8}`
        : "";
    const driveSyncWarning = driveSyncProblem?.key === driveSetupKey ? driveSyncProblem.message : "";
    const productionDriveCards = [
        ...(projectContext && (effectiveProject?.driveBrutosVideosFolderId || effectiveProject?.driveBrutosImagensFolderId)
          ? [
              { key: "raw-video", folder: getProjectRawVideoFolder(effectiveProject), label: "Brutos vídeos", description: "Vídeos originais da captação." },
              { key: "raw-images", folder: getProjectRawImagesFolder(effectiveProject), label: "Brutos imagens", description: "Fotos originais da captação." },
            ]
          : [{ key: "selection", folder: selectionFolder, label: projectContext ? "Materiais do projeto" : "Selecionados para edição", description: projectContext ? "Materiais usados na execução deste projeto." : "Somente fotos e vídeos escolhidos para o editor. Os arquivos brutos permanecem no dispositivo de captura." }]),
        { key: "final", folder: finalDeliverablesFolder, label: "Entregáveis finais", description: "Vídeo final diretamente na pasta; galeria de fotos em um álbum." },
        { key: "fixed", folder: fixedAssetsFolder, label: "Ativos fixos do cliente", description: "Logo, identidade visual e arquivos permanentes do cliente." },
    ].filter((item, index, items) => !item.folder.url || items.findIndex((candidate) => sameDriveFolder(candidate.folder, item.folder)) === index);
    const selectedContrato = useMemo(() => contratos.find((item) => item.id === selectedCycle?.contrato_id) ?? null, [contratos, selectedCycle]);
    const stageTasks = useMemo(() => tarefas
        .filter((task) => task.arquivado !== true && task.peca_conteudo_id === peca?.id)
        .sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0) || String(a.titulo || "").localeCompare(String(b.titulo || ""), "pt-BR")), [tarefas, peca?.id]);
    const taskGeneration = useMemo(() => getPieceTaskGenerationState(peca || {}, tarefas), [peca, tarefas]);
    const publicationTaskOwners = useMemo(() => [...new Set(stageTasks
        .filter((task) => task.tipo === "publicacao")
        .flatMap((task) => taskResponsibleNames(task, taskResponsibleDirectory)))], [stageTasks, taskResponsibleDirectory]);
    const selectedProduto = useMemo(() => catalogo.find((item) => item.id === selectedContrato?.produto_catalogo_id)?.nome_produto ?? null, [catalogo, selectedContrato]);
    useEffect(() => {
        const contextClientId = selectedCycle?.cliente_id || selectedProject?.cliente_id;
        if (contextClientId) setValue("cliente_id", contextClientId, { shouldDirty: true });
    }, [selectedCycle, selectedProject, setValue]);
    useEffect(() => {
        setSyncedCycle(null);
    }, [selectedCycle?.id]);
    useEffect(() => {
        setSyncedProject(null);
    }, [selectedProject?.id]);
    useEffect(() => {
        setSyncedCliente(null);
    }, [selectedCliente?.id]);
    const isEditing = Boolean(peca?.id);
    const structuralContextLocked = Boolean(isEditing && (peca?.ciclo_mensal_id || peca?.projeto_id));
    const contextLabel = selectedCycle?.nome_ciclo || selectedProject?.nome_projeto || "Sem contexto operacional";
    const currentPieceType = watch("tipo_de_peca") || peca?.tipo_de_peca || "outro";
    const typeLabel = pieceFormatLabel(currentPieceType);
    const multiFileDelivery = isMultiFilePieceFormat(currentPieceType);
    const isPhotoDelivery = currentPieceType === "foto";
    const linkedDeliveryUrl = watch("link_do_arquivo") || peca?.link_do_arquivo || "";
    const handleEnsureDrive = async ({ silentError = false } = {}) => {
        if (!selectedCliente?.id || (!selectedCycle?.id && !selectedProject?.id)) return;
        const result = await ensureDrive.mutateAsync({
            clienteId: selectedCliente.id,
            ...(selectedCycle?.id ? { cicloId: selectedCycle.id, mesReferencia: selectedCycle.mes_referencia } : { projetoId: selectedProject.id }),
            silentError,
        });
        setDriveSyncProblem(null);
        if (result?.cliente) setSyncedCliente({ ...selectedCliente, id: selectedCliente.id, ...result.cliente });
        if (result?.ciclo) setSyncedCycle({ ...selectedCycle, id: selectedCycle.id, ...result.ciclo });
        if (result?.projeto) setSyncedProject({ ...selectedProject, id: selectedProject.id, ...result.projeto });
    };

    const handleLinkExternalRoteiro = async () => {
        const url = String(externalRoteiroUrl || "").trim();
        if (!peca?.id || !url) {
            toast.warning("Cole o link do PDF do roteiro no Drive.");
            return;
        }
        try {
            new URL(url);
        } catch {
            toast.warning("Informe um link válido para o PDF do roteiro.");
            return;
        }

        setLinkingExternalRoteiro(true);
        try {
            unwrapCommandResult(await atualizarPeca(peca.id, {
                roteiro_drive_url: url,
                roteiro_drive_saved_at: new Date().toISOString(),
                status_roteiro: "gerado",
            }, { deferProductionSync: true }));
            void queryClient.invalidateQueries({ queryKey: nextOsKeys.pecas() });
            toast.success("Roteiro externo vinculado a este entregável.");
        } catch (error) {
            toast.error(error?.message || "Não foi possível vincular o roteiro externo.");
        } finally {
            setLinkingExternalRoteiro(false);
        }
    };
    useEffect(() => {
        const context = selectedCycle || selectedProject;
        const structureCurrent = Number(effectiveCliente?.driveStructureVersion || 0) >= 8 && Number((effectiveCycle || effectiveProject)?.driveStructureVersion || 0) >= (projectContext ? 9 : 8);
        if (!open || !selectedCliente?.id || !context?.id || (structureCurrent && fixedAssetsFolder.url && finalDeliverablesFolder.url) || ensureDrive.isPending) return;
        const syncKey = driveSetupKey;
        // Uma tentativa passiva por contexto: nem falhas de conexão nem
        // mudanças de aba devem repetir a mutação e seus avisos.
        if (!claimDriveAutoSetupAttempt(autoDriveSyncRef.current, syncKey)) return;
        void handleEnsureDrive({ silentError: true }).catch((error) => {
            const connectionLost = ["GOOGLE_NOT_CONNECTED", "GOOGLE_REFRESH_REVOKED", "GOOGLE_SERVICE_DISABLED"].includes(String(error?.code || ""))
                || /conexão com o google workspace expirou|reconecte esta empresa/i.test(String(error?.message || ""));
            setDriveSyncProblem({
                key: syncKey,
                message: connectionLost
                    ? "Google Drive desconectado. Um administrador precisa reconectar a empresa em Configurações para enviar arquivos. A edição deste entregável continua disponível."
                    : "A estrutura do Drive não pôde ser sincronizada. Você pode editar este entregável e tentar novamente em Pastas do Drive.",
            });
        });
    }, [open, selectedCliente?.id, selectedCycle?.id, selectedProject?.id, selectedCycle?.mes_referencia, fixedAssetsFolder.url, finalDeliverablesFolder.url, ensureDrive.isPending]); // eslint-disable-line react-hooks/exhaustive-deps
    const onSubmit = handleSubmit(async (values) => {
        // Campos estruturais preservam a fonte de verdade do ciclo/projeto e do catálogo.
        // Mesmo que o DOM seja manipulado, a edição operacional não altera essa estrutura.
        const structuralValues = structuralContextLocked ? {
            nome_peca: values.nome_peca || peca?.nome_peca || "",
            ciclo_mensal_id: peca?.ciclo_mensal_id || "",
            projeto_id: peca?.projeto_id || "",
            cliente_id: peca?.cliente_id || selectedCycle?.cliente_id || selectedProject?.cliente_id || "",
            tipo_de_peca: values.tipo_de_peca || peca?.tipo_de_peca || "outro",
            ordem_da_peca: Number(peca?.ordem_da_peca ?? values.ordem_da_peca ?? 0),
            produto: peca?.produto ?? values.produto,
        } : {};
        const completed = ["aprovado", "publicado"].includes(values.status_da_peca);
        const projectPhotoTotal = peca?.projeto_id && !peca?.ciclo_mensal_id && peca?.tipo_de_peca === "foto"
            && peca?.controle_entregavel === "lote" ? Math.max(1, Number(peca.quantidade_total || 1)) : 1;
        const editableValues = { ...values };
        delete editableValues.link_do_arquivo;
        const payload = {
            ...editableValues,
            ...structuralValues,
            cliente_id: structuralContextLocked
                ? structuralValues.cliente_id
                : values.cliente_id || selectedCycle?.cliente_id || selectedProject?.cliente_id || "",
            produto: structuralContextLocked ? structuralValues.produto : values.produto || selectedProduto || "",
            controle_entregavel: projectPhotoTotal > 1 ? "lote" : "individual",
            quantidade_total: projectPhotoTotal,
            quantidade_concluida: completed ? projectPhotoTotal : 0,
            link_brutos: peca?.link_brutos || values.link_brutos || "",
            publicado: values.status_da_peca === "publicado",
        };
        const { id: _id, ...data } = payload;
        // Salvar uma legenda ou um responsável com o modal antigo aberto
        // nunca deve reverter o status mais recente confirmado pelo backend.
        if (isEditing && peca?.tipo_de_peca === "foto") delete data.quantidade_concluida;
        if (isEditing && dirtyFields.status_da_peca !== true) {
            delete data.status_da_peca;
            delete data.publicado;
            delete data.quantidade_concluida;
        }
        const saving = savePeca.mutateAsync({ id: peca?.id, data });
        onOpenChange(false);
        void saving
            .then(() => {
                if (!isEditing) reset(getPecaDefaultValues(undefined));
            })
            .catch(() => onOpenChange(true));
    });
    const handleFormatChange = async () => {
        if (!peca?.id || !pendingFormat || pendingFormat === currentPieceType) {
            setFormatDialogOpen(false);
            return;
        }
        const previousType = currentPieceType;
        const previousName = watch("nome_peca") || peca.nome_peca;
        const nextName = renameStandardPieceForFormat(previousName, currentPieceType, pendingFormat);
        const nextFormat = pendingFormat;
        setValue("tipo_de_peca", /** @type {any} */ (nextFormat), { shouldDirty: false });
        setValue("nome_peca", nextName, { shouldDirty: false });
        setFormatDialogOpen(false);

        void savePeca.mutateAsync({ id: peca.id, data: { tipo_de_peca: nextFormat, nome_peca: nextName } })
            .then(async () => {
                const afterPiece = { ...peca, tipo_de_peca: nextFormat, nome_peca: nextName };
                try {
                    const reconciliation = await reconcilePieceTasksAfterFormatChange({ beforePiece: peca, afterPiece, ciclo: selectedCycle });
                    void queryClient.invalidateQueries({ queryKey: nextOsKeys.tarefas() });
                    if (reconciliation.archived || reconciliation.created) {
                        toast.success(`Formato atualizado: ${reconciliation.archived} tarefa(s) antiga(s) arquivada(s) e ${reconciliation.created} nova(s) criada(s).`);
                    }
                    for (const warning of reconciliation.warnings || []) toast.warning(warning);
                } catch (error) {
                    toast.warning(`O formato foi alterado, mas as tarefas não puderam ser reconciliadas automaticamente: ${error?.message || "erro inesperado"}`);
                }
            })
            .catch(() => {
                setValue("tipo_de_peca", /** @type {any} */ (previousType), { shouldDirty: false });
                setValue("nome_peca", previousName, { shouldDirty: false });
            });
    };
    const handleDelete = async () => {
        if (!peca?.id)
            return;
        setDeleteDialogOpen(false);
        onOpenChange(false);
        void deletePeca.mutateAsync(peca.id).catch(() => onOpenChange(true));
    };
    const isBusy = savePeca.isPending || deletePeca.isPending;
    return (<>
      <BaseModal open={open} onOpenChange={onOpenChange} title={peca?.id ? "Editar entregável" : "Novo entregável"} description={structuralContextLocked ? "Ajustes, arquivos e publicação" : "Entregável operacional de ciclo ou projeto"} className="max-w-3xl">
        <form onSubmit={onSubmit} className="os-modal-form space-y-4" noValidate>
          {structuralContextLocked ? (
            <div className="rounded-2xl border border-next-cyan/20 bg-next-cyan/5 px-3 py-3 sm:px-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-base font-black text-foreground">{watch("nome_peca") || peca?.nome_peca || "Entregável"}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{selectedCliente?.nome || "Cliente"}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{contextLabel}</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                  <span className="inline-flex min-h-8 items-center rounded-full border border-next-cyan/20 bg-next-cyan/10 px-3 py-1 text-xs font-semibold text-next-cyan">{typeLabel}</span>
                  {canSave ? (
                    <button
                      type="button"
                      onClick={() => { setPendingFormat(currentPieceType); setFormatDialogOpen(true); }}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[11px] font-semibold text-muted-foreground transition hover:border-next-pink/30 hover:text-next-pink"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" /> Trocar formato
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {!SCRIPTABLE_PIECE_TYPES.has(currentPieceType) ? (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIaModalOpen(true)}
                className="flex items-center gap-2 rounded-xl border border-next-pink/30 bg-next-pink/10 px-4 py-2 text-sm font-semibold text-next-pink hover:bg-next-pink/20 transition-colors"
              >
                <span>✨</span> Gerar conteúdo com IA
              </button>
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {!structuralContextLocked ? <>
              <FormField label="Nome do entregável" required error={errors.nome_peca?.message}>
                <input {...register("nome_peca")} className={editableControlClassName}/>
              </FormField>

              <FormField label="Tipo de entregável" error={errors.tipo_de_peca?.message}>
                <select {...register("tipo_de_peca")} className={editableControlClassName}>
                  {PIECE_FORMAT_OPTIONS.map((item) => (<option key={item.value} value={item.value}>{item.label}</option>))}
                </select>
              </FormField>

              <FormField label="Ciclo mensal" error={errors.ciclo_mensal_id?.message}>
                <select value={cicloId || ""} onChange={(event) => {
                  setValue("ciclo_mensal_id", event.target.value, { shouldDirty: true });
                  if (event.target.value) setValue("projeto_id", "", { shouldDirty: true });
                }} className={editableControlClassName}>
                  <option value="">Sem ciclo</option>
                  {ciclos.map((ciclo) => (<option key={ciclo.id} value={ciclo.id}>{ciclo.nome_ciclo}</option>))}
                </select>
              </FormField>

              <FormField label="Projeto One-Demand">
                <select value={projetoId || ""} onChange={(event) => {
                  setValue("projeto_id", event.target.value, { shouldDirty: true });
                  if (event.target.value) setValue("ciclo_mensal_id", "", { shouldDirty: true });
                }} className={editableControlClassName}>
                  <option value="">Sem projeto</option>
                  {projetos.map((projeto) => (<option key={projeto.id} value={projeto.id}>{projeto.nome_projeto}</option>))}
                </select>
              </FormField>

              <FormField label="Cliente" error={errors.cliente_id?.message}>
                <select {...register("cliente_id")} className={editableControlClassName}>
                  <option value="">Selecionar...</option>
                  {clientes.map((cliente) => (<option key={cliente.id} value={cliente.id}>{clientDisplayName(cliente)}</option>))}
                </select>
              </FormField>
            </> : null}

            <FormField label="Tema / título" error={errors.tema_titulo?.message} className="col-span-full">
              <input {...register("tema_titulo")} className={editableControlClassName}/>
            </FormField>

            <div className="col-span-full grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:gap-3">
              <FormField label="Canal" error={errors.canal?.message} className="min-w-0">
                <select {...register("canal")} className={`${editableControlClassName} min-w-0 px-2 text-xs sm:px-4 sm:text-sm`}>
                  {["Instagram", "TikTok", "YouTube", "Facebook", "LinkedIn", "Reels", "Stories", "Feed", "Outro"].map((item) => (<option key={item} value={item}>
                      {item}
                    </option>))}
                </select>
              </FormField>

              <FormField label="Status" error={errors.status_da_peca?.message} className="min-w-0">
                <select {...register("status_da_peca")} className={`${editableControlClassName} min-w-0 px-2 text-center text-xs sm:px-4 sm:text-sm`}>
                  {PECA_STATUS_OPTIONS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Prazo operacional" error={errors.prazo?.message} className="min-w-0 [&>span]:text-[10px] [&>span]:tracking-[0.12em] sm:[&>span]:text-xs sm:[&>span]:tracking-widest">
                <PrettyDateInput value={watch("prazo")} registration={register("prazo")} ariaLabel="Prazo operacional" />
                <p className="mt-1 text-[10px] leading-4 text-muted-foreground sm:text-xs">Data limite para ficar pronto.</p>
              </FormField>

              <FormField label="Publicação prevista" error={errors.data_publicacao_prevista?.message} className="min-w-0 [&>span]:text-[10px] [&>span]:tracking-[0.12em] sm:[&>span]:text-xs sm:[&>span]:tracking-widest">
                <PrettyDateInput value={watch("data_publicacao_prevista")} registration={register("data_publicacao_prevista")} ariaLabel="Publicação prevista" />
                <p className="mt-1 text-[10px] leading-4 text-muted-foreground sm:text-xs">Data editorial planejada.</p>
                {peca?.data_publicacao_real ? <p className="mt-1 text-[10px] leading-4 text-green-400 sm:text-xs">Real: {formatDateBR(peca.data_publicacao_real)}</p> : null}
              </FormField>
            </div>

            <div className="col-span-full">
              <Controller
                control={control}
                name="responsavel_id"
                render={({ field }) => (
                  <ResponsibleUserSelect resource="PecaConteudo" value={field.value} onChange={field.onChange} required disabled={isBusy} label="Responsável de referência" />
                )}
              />
              <p className="mt-1 text-[11px] text-muted-foreground">Referência geral; responsáveis por etapa ficam nas tarefas.</p>
              {errors.responsavel_id?.message ? <p className="mt-1 text-xs text-red-400">{errors.responsavel_id.message}</p> : null}
            </div>

            {structuralContextLocked ? <>
              <input type="hidden" {...register("nome_peca")} />
              <input type="hidden" {...register("tipo_de_peca")} />
            </> : null}
            <input type="hidden" {...register("link_do_arquivo")} />
          </div>

          {peca?.id && String(peca?.comentario_cliente || "").trim() ? (
            <section className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.06] p-4">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-400/20 bg-amber-400/10 text-amber-300">
                  <MessageSquareWarning className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-black text-amber-200">Ajuste solicitado pelo cliente</p>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-foreground/80">{peca.comentario_cliente}</p>
                </div>
              </div>
            </section>
          ) : null}

          {peca?.id && peca.status_override_ativo ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-next-cyan/20 bg-next-cyan/[0.05] px-3 py-2.5">
              <p className="text-[11px] text-muted-foreground">Status alterado manualmente.</p>
              <button
                type="button"
                onClick={() => resumeAutomaticStatus.mutate(peca.id)}
                disabled={resumeAutomaticStatus.isPending}
                className="rounded-lg border border-next-cyan/25 bg-next-cyan/10 px-2.5 py-1.5 text-[11px] font-semibold text-next-cyan disabled:opacity-50"
              >
                {resumeAutomaticStatus.isPending ? "Retomando..." : "Retomar automático"}
              </button>
            </div>
          ) : null}

          {peca?.id ? (
            <details className="rounded-2xl border border-border bg-secondary/35">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden">
                <span>Equipe e tarefas</span>
                <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">{stageTasks.length} etapa(s)</span>
              </summary>
              <div className="border-t border-border px-3 py-3 sm:px-4">
                <div className="flex flex-wrap gap-2">
                  <Link to={`/os/tarefas?peca=${encodeURIComponent(peca.id)}`} className="rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:border-next-cyan/30 hover:text-next-cyan">Abrir tarefas</Link>
                  {peca.ciclo_mensal_id && taskGeneration.missingTemplates.length ? <button type="button" onClick={() => setTasksDialogOpen(true)} className="rounded-lg border border-next-pink/25 bg-next-pink/10 px-3 py-2 text-xs font-semibold text-next-pink hover:bg-next-pink/15">Gerar faltantes ({taskGeneration.missingTemplates.length})</button> : null}
                </div>
                {stageTasks.length ? (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {stageTasks.map((task) => {
                      const owners = taskResponsibleNames(task, taskResponsibleDirectory);
                      return (
                        <div key={task.id} className="rounded-xl border border-border bg-card/70 px-3 py-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-next-cyan">{TASK_TYPE_LABELS[task.tipo] || task.tipo || "Etapa"}</p>
                              <p className="mt-0.5 truncate text-xs font-semibold text-foreground">{task.titulo || "Tarefa da etapa"}</p>
                            </div>
                            <span className="inline-flex h-6 min-w-[5.2rem] shrink-0 items-center justify-center rounded-full border border-border px-2 text-center text-[10px] text-muted-foreground">{TASK_STATUS_LABELS[task.status] || task.status || "Pendente"}</span>
                          </div>
                          <p className="mt-1.5 truncate text-[11px] text-muted-foreground">{owners.length ? owners.join(", ") : "Sem responsável"}</p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted-foreground">Nenhuma tarefa vinculada a este entregável.</p>
                )}
              </div>
            </details>
          ) : null}

          {peca?.id && SCRIPTABLE_PIECE_TYPES.has(currentPieceType) ? (
            <details className="rounded-2xl border border-border bg-secondary/35">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden">
                <span>Opções de roteiro</span>
                <span className="text-[10px] font-medium text-muted-foreground">Exceções</span>
              </summary>
              <div className="space-y-3 border-t border-border px-3 py-3 sm:px-4">
                <p className="text-xs leading-relaxed text-muted-foreground">O roteiro principal do ciclo fica na pasta de roteiros do ciclo. Use estas opções só para uma exceção deste entregável.</p>
                <Link
                  to={`/os/roteiros?cliente=${encodeURIComponent(selectedCliente?.id || "")}&ciclo=${encodeURIComponent(selectedCycle?.id || "")}&peca=${encodeURIComponent(peca.id)}`}
                  className="inline-flex items-center gap-2 rounded-xl border border-next-pink/25 bg-next-pink/10 px-3 py-2 text-xs font-semibold text-next-pink"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Abrir Roteiros IA
                </Link>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="url"
                    value={externalRoteiroUrl}
                    onChange={(event) => setExternalRoteiroUrl(event.target.value)}
                    placeholder="Link de roteiro externo"
                    className={editableControlClassName}
                  />
                  <button
                    type="button"
                    onClick={() => void handleLinkExternalRoteiro()}
                    disabled={linkingExternalRoteiro || !externalRoteiroUrl.trim()}
                    className="shrink-0 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground disabled:opacity-40"
                  >
                    {linkingExternalRoteiro ? "Vinculando..." : "Vincular"}
                  </button>
                </div>
              </div>
            </details>
          ) : null}

          <div className="flex flex-col gap-3">
            {driveSyncWarning ? (
              <p role="status" className="order-1 rounded-xl border border-amber-400/20 bg-amber-400/[0.04] px-3 py-2 text-[11px] leading-5 text-muted-foreground">
                {driveSyncWarning}
              </p>
            ) : null}
            <details className="order-2 rounded-2xl border border-border bg-secondary/35">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden">
                <span>Pastas do Drive</span>
                <span className="text-[10px] font-medium text-muted-foreground">Produção e edição</span>
              </summary>
              <div className="grid grid-cols-1 gap-3 border-t border-border p-3 md:grid-cols-2">
                {productionDriveCards.map((item) => (
                  <DriveFolderLink
                    key={item.key}
                    url={item.folder.url}
                    label={item.label}
                    description={item.description}
                    loading={ensureDrive.isPending}
                    onCreate={!item.folder.url && selectedCliente?.id && (selectedCycle?.id || selectedProject?.id) ? () => void handleEnsureDrive().catch(() => undefined) : undefined}
                    createLabel="Criar estrutura"
                  />
                ))}
              </div>
            </details>
            {peca?.id && canSave && currentUploadTarget ? (
              <div className="order-1 space-y-3 rounded-2xl border border-next-cyan/20 bg-next-cyan/[0.04] p-3">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Entrega final</p>
                  {isPhotoDelivery ? (
                    <PhotoAlbumLink pieceId={peca.id} linkedUrl={linkedDeliveryUrl} empresaId={empresaId} canDiscover={peca?.status_da_peca !== "cancelado"} enabled={open}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-next-pink/25 bg-next-pink/10 px-2.5 py-1.5 text-[11px] font-semibold text-next-pink disabled:opacity-50"
                      onLinked={(url, result) => {
                        if (activePieceRef.current !== peca.id) return;
                        const count = result?.completedCount;
                        setValue("link_do_arquivo", url, { shouldDirty: false });
                        if (Number.isInteger(count)) setValue("quantidade_concluida", count, { shouldDirty: false });
                        if (url === peca.link_do_arquivo && (!Number.isInteger(count) || Number(peca.quantidade_concluida || 0) === count) && !result?.updated) return;
                        const patch = { link_do_arquivo: url, ...(Number.isInteger(count) ? { quantidade_concluida: count } : {}) };
                        queryClient.setQueryData(nextOsKeys.pecas(), (current) => Array.isArray(current) ? current.map((item) => item.id === peca.id ? { ...item, ...patch } : item) : current);
                        void queryClient.invalidateQueries({ queryKey: nextOsKeys.pecas() });
                      }} />
                  ) : String(linkedDeliveryUrl).trim() ? (
                    <a href={watch("link_do_arquivo") || peca?.link_do_arquivo} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-next-pink/25 bg-next-pink/10 px-2.5 py-1.5 text-[11px] font-semibold text-next-pink">
                      <ExternalLink className="h-3.5 w-3.5" /> Assistir entregável
                    </a>
                  ) : null}
                </div>
                <DriveUploadButton
                  clienteId={selectedCliente?.id}
                  cicloId={selectedCycle?.id}
                  projetoId={selectedProject?.id}
                  pecaId={peca.id}
                  tarefaId=""
                  target={currentUploadTarget}
                  label={isPhotoDelivery ? "Selecionar e enviar fotos" : multiFileDelivery ? "Enviar arquivos do carrossel" : "Enviar arquivo final"}
                  displayName={watch("nome_peca") || peca?.nome_peca || "Entregável"}
                  multiple={multiFileDelivery}
                  album={isPhotoDelivery}
                  existingUrl={isPhotoDelivery ? photoAlbumHref(linkedDeliveryUrl) : linkedDeliveryUrl}
                  existingLabel={isPhotoDelivery ? "Álbum de fotos" : multiFileDelivery ? "Pasta do carrossel" : "Arquivo final"}
                  onUploaded={async (result) => {
                    const webViewLink = String(result?.webViewLink || "").trim();
                    if (!webViewLink) throw new Error("O Google Drive recebeu o arquivo, mas não retornou o link final.");
                    const finalTarget = ["deliverables", "deliverables_flyer", "deliverables_video", "project_deliverables"].includes(currentUploadTarget);
                    const rawTarget = ["raw_video", "raw_photos", "projects", "project_materials"].includes(currentUploadTarget);
                    // O backend do upload já confirmou e vinculou o arquivo e
                    // avançou o status quando permitido. Evitar uma segunda
                    // escrita que compete com a automação e cria override manual.
                    const statusAdvanced = result?.statusAdvanced === true;

                    // Um upload iniciado no modal antigo nao pode escrever nos campos
                    // de outro entregavel aberto durante a transferencia.
                    const sameOpenPiece = activePieceRef.current === peca.id;
                    if (sameOpenPiece && finalTarget) setValue("link_do_arquivo", webViewLink, { shouldDirty: false });
                    if (sameOpenPiece && rawTarget) setValue("link_brutos", webViewLink, { shouldDirty: false });
                    if (statusAdvanced && sameOpenPiece) {
                      setValue("status_da_peca", "aguardando_aprovacao", { shouldDirty: false });
                      toast.success("Arquivo final confirmado. O entregável avançou para Aguardando cliente.");
                    }

                    queryClient.setQueryData(nextOsKeys.pecas(), (current) => Array.isArray(current)
                      ? current.map((item) => item.id === peca.id
                        ? {
                            ...item,
                            ...(finalTarget ? { link_do_arquivo: webViewLink } : {}),
                            ...(rawTarget ? { link_brutos: webViewLink } : {}),
                            ...(statusAdvanced ? {
                              status_da_peca: "aguardando_aprovacao",
                              status_source: "automatico",
                              status_override_ativo: false,
                            } : {}),
                          }
                        : item)
                      : current);
                    void queryClient.invalidateQueries({ queryKey: nextOsKeys.pecas() });
                  }}
                  onRemoved={(result) => {
                    if (activePieceRef.current === peca.id) {
                      setValue("link_do_arquivo", "", { shouldDirty: false });
                      if (isPhotoDelivery) setValue("quantidade_concluida", 0, { shouldDirty: false });
                    }
                    if (result?.statusReverted) {
                      if (activePieceRef.current === peca.id) setValue("status_da_peca", "producao", { shouldDirty: false });
                      toast.info("Arquivo final removido. O entregável voltou para Produção.");
                    }
                    queryClient.setQueryData(nextOsKeys.pecas(), (current) => Array.isArray(current)
                      ? current.map((item) => item.id === peca.id
                        ? {
                            ...item,
                            link_do_arquivo: "",
                            ...(isPhotoDelivery ? { quantidade_concluida: 0 } : {}),
                            ...(result?.statusReverted ? {
                              status_da_peca: "producao",
                              status_source: "automatico",
                              status_override_ativo: false,
                            } : {}),
                          }
                        : item)
                      : current);
                    void queryClient.invalidateQueries({ queryKey: nextOsKeys.pecas() });
                  }}
                />
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            <FormField label="Legenda pronta" error={errors.legenda_pronta?.message}>
              <textarea rows={3} {...register("legenda_pronta")} className={`${editableControlClassName} resize-none`}/>
            </FormField>
          </div>

          {peca?.id ? <SocialPublishPanel piece={{ ...peca, legenda_pronta: watch("legenda_pronta"), data_publicacao_prevista: watch("data_publicacao_prevista"), status_da_peca: watch("status_da_peca") }} clientId={peca?.cliente_id || selectedCycle?.cliente_id || selectedProject?.cliente_id || ""} publicationResponsibles={publicationTaskOwners} /> : null}

          <div className="os-modal-footer flex flex-wrap items-center justify-between gap-3">
            <div>
              {peca?.id && canArchive ? (<button type="button" onClick={() => setDeleteDialogOpen(true)} className="text-sm text-red-400 transition-colors hover:text-red-300" disabled={isBusy}>
                  Arquivar entregável
                </button>) : null}
            </div>

            <div className="flex gap-3">
              <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60" disabled={isBusy}>
                Cancelar
              </button>

              {canSave ? <button type="submit" disabled={isBusy} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {savePeca.isPending ? "Salvando..." : "Salvar entregável"}
              </button> : null}
            </div>
          </div>
        </form>
      </BaseModal>

      {tasksDialogOpen && peca?.id && peca?.ciclo_mensal_id ? <GerarTarefasPecaDialog
        peca={peca}
        ciclo={selectedCycle}
        cliente={selectedCliente}
        tarefas={tarefas}
        onClose={() => setTasksDialogOpen(false)}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: nextOsKeys.tarefas() });
        }}
      /> : null}

      <GerarConteudoIAModal
        open={iaModalOpen}
        onClose={() => setIaModalOpen(false)}
        peca={{ ...peca, ...Object.fromEntries(Object.entries({ nome_peca: watch("nome_peca"), tema_titulo: watch("tema_titulo"), tipo_de_peca: watch("tipo_de_peca"), canal: watch("canal"), comentario_cliente: watchFormValue("comentario_cliente") }).filter(([, v]) => v)) }}
        ciclo={selectedCycle}
        cliente={selectedCliente}
        contrato={selectedContrato}
        produto={selectedProduto}
        onSave={(data) => {
          if (data.legenda_pronta) setValue("legenda_pronta", data.legenda_pronta, { shouldDirty: true });
          if (data.tema_titulo && !watch("tema_titulo")) setValue("tema_titulo", data.tema_titulo, { shouldDirty: true });
          if (data.prompt_ia) setFormValue("prompt_ia", data.prompt_ia, { shouldDirty: true });
        }}
      />

      <AlertDialog open={formatDialogOpen} onOpenChange={setFormatDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Trocar formato do entregável</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              O entregável mantém o mesmo vínculo com o ciclo e continua contando como uma unidade. Se o nome estiver no padrão, ele acompanha o novo formato automaticamente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3">
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">Novo formato</label>
            <select value={pendingFormat || currentPieceType} onChange={(event) => setPendingFormat(event.target.value)} className={editableControlClassName}>
              {PIECE_FORMAT_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            {String(peca?.link_do_arquivo || watch("link_do_arquivo") || "").trim() ? (
              <p className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2 text-xs leading-relaxed text-amber-200">
                Este entregável já possui uma entrega final vinculada. Ela será preservada; depois da troca, confira se precisa remover ou substituir o material.
              </p>
            ) : null}
            {pendingFormat && pendingFormat !== currentPieceType ? (
              <p className="text-xs text-muted-foreground">Nome após a troca: <span className="font-semibold text-foreground">{renameStandardPieceForFormat(watch("nome_peca") || peca?.nome_peca, currentPieceType, pendingFormat)}</span></p>
            ) : null}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={savePeca.isPending} className="border-border bg-secondary text-foreground">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleFormatChange()} disabled={savePeca.isPending || !pendingFormat || pendingFormat === currentPieceType} className="bg-next-pink text-white hover:bg-next-pink/90">
              {savePeca.isPending ? "Alterando..." : "Trocar formato"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar entregável?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Essa ação removerá o entregável do board operacional.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-secondary text-foreground hover:bg-secondary/80">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 text-white hover:bg-red-500/90">
              {deletePeca.isPending ? "Arquivando..." : "Arquivar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>);
}
