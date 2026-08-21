import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@/components/ui/alert-dialog";
import { getPecaDefaultValues, PECA_STATUS_OPTIONS, pecaFormSchema } from "@/features/os/pecas/peca.schema";
import { useDeletePecaMutation, useSavePecaMutation } from "@/hooks/next-os/useNextOS";
import { GerarConteudoIAModal } from "@/features/os/pecas/GerarConteudoIAModal";
import { OrganizarBriefingIAModal } from "@/features/os/shared/OrganizarBriefingIAModal";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { useEnsureDriveStructureMutation } from "@/hooks/next-os/useNextOS";
import { getClientFixedAssetsFolder, getCycleDeliverablesFolder, getCycleDriveFolder, getCycleSelectionFolder, resolveDriveFolderForPiece } from "@/services/drive/driveFolders";
import { useAuth } from "@/lib/AuthContext";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { formatDateBR } from "@/lib/date-format";

/** @typedef {import("zod").input<typeof pecaFormSchema> & { comentario_cliente?: string, prompt_ia?: string }} PecaFormValues */

const editableControlClassName = `${formControlClassName} border-white/20 bg-[#0a0a0a] hover:border-white/30 focus:ring-1 focus:ring-next-pink/20`;
const lockedControlClassName = "w-full cursor-not-allowed rounded-xl border border-white/[0.06] bg-white/[0.035] px-4 py-2.5 text-sm text-white/40 outline-none";

export function PecaModal({ open, onOpenChange, peca, ciclos, projetos = [], clientes, contratos = [], catalogo = [] }) {
    const { canPerform } = useAuth();
    const canSave = canPerform(peca?.id ? "update" : "create", "PecaConteudo");
    const canArchive = canPerform("archive", "PecaConteudo");
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [iaModalOpen, setIaModalOpen] = useState(false);
    const [briefingModalOpen, setBriefingModalOpen] = useState(false);
    const [syncedCycle, setSyncedCycle] = useState(null);
    const [syncedCliente, setSyncedCliente] = useState(null);
    const savePeca = useSavePecaMutation();
    const deletePeca = useDeletePecaMutation();
    const ensureDrive = useEnsureDriveStructureMutation();
    const { control, register, handleSubmit, reset, watch, setValue, formState: { errors }, } = useForm({
        resolver: zodResolver(pecaFormSchema),
        defaultValues: getPecaDefaultValues(peca),
    });
    const watchFormValue = /** @type {import("react-hook-form").UseFormWatch<PecaFormValues>} */ (watch);
    const setFormValue = /** @type {import("react-hook-form").UseFormSetValue<PecaFormValues>} */ (setValue);
    // Depênda apenas do id para evitar reset indevido por re-render com o mesmo objeto
    useEffect(() => {
        reset(getPecaDefaultValues(peca));
    }, [peca?.id, peca?.data_publicacao_prevista, reset]); // eslint-disable-line react-hooks/exhaustive-deps
    const cicloId = watch("ciclo_mensal_id");
    const projetoId = watch("projeto_id");
    const clienteId = watch("cliente_id");
    const selectedCycle = useMemo(() => ciclos.find((item) => item.id === cicloId) ?? null, [ciclos, cicloId]);
    const selectedProject = useMemo(() => projetos.find((item) => item.id === projetoId) ?? null, [projetos, projetoId]);
    const selectedCliente = useMemo(() => clientes.find((item) => item.id === (clienteId || selectedCycle?.cliente_id || selectedProject?.cliente_id)) ?? null, [clientes, clienteId, selectedCycle, selectedProject]);
    const effectiveCliente = syncedCliente?.id === selectedCliente?.id ? { ...selectedCliente, ...syncedCliente } : selectedCliente;
    const effectiveCycle = syncedCycle?.id === selectedCycle?.id ? { ...selectedCycle, ...syncedCycle } : selectedCycle;
    const pieceDriveContext = {
        ...peca,
        status_da_peca: watch("status_da_peca"),
        tipo_de_peca: watch("tipo_de_peca"),
    };
    const monthlyFolder = getCycleDriveFolder(effectiveCycle || {});
    const destinationFolder = resolveDriveFolderForPiece(pieceDriveContext, effectiveCycle || {});
    const fixedAssetsFolder = getClientFixedAssetsFolder(effectiveCliente || {});
    const selectionFolder = getCycleSelectionFolder(effectiveCycle || {});
    const finalDeliverablesFolder = getCycleDeliverablesFolder(effectiveCycle || {});
    const selectedContrato = useMemo(() => contratos.find((item) => item.id === selectedCycle?.contrato_id) ?? null, [contratos, selectedCycle]);
    const selectedProduto = useMemo(() => catalogo.find((item) => item.id === selectedContrato?.produto_catalogo_id)?.nome_produto ?? null, [catalogo, selectedContrato]);
    useEffect(() => {
        const contextClientId = selectedCycle?.cliente_id || selectedProject?.cliente_id;
        if (contextClientId) setValue("cliente_id", contextClientId, { shouldDirty: true });
    }, [selectedCycle, selectedProject, setValue]);
    useEffect(() => {
        setSyncedCycle(null);
    }, [selectedCycle?.id]);
    useEffect(() => {
        setSyncedCliente(null);
    }, [selectedCliente?.id]);
    const isEditing = Boolean(peca?.id);
    const structuralContextLocked = Boolean(isEditing && (peca?.ciclo_mensal_id || peca?.projeto_id));
    const structuralOriginLabel = peca?.ciclo_mensal_id ? "ciclo mensal" : peca?.projeto_id ? "projeto One-Demand" : "origem";
    const handleEnsureDrive = async () => {
        if (!selectedCliente?.id || !selectedCycle?.id) return;
        const result = await ensureDrive.mutateAsync({
            clienteId: selectedCliente.id,
            cicloId: selectedCycle.id,
            mesReferencia: selectedCycle.mes_referencia,
        });
        if (result?.cliente) setSyncedCliente({ ...selectedCliente, id: selectedCliente.id, ...result.cliente });
        if (result?.ciclo) setSyncedCycle({ ...selectedCycle, id: selectedCycle.id, ...result.ciclo });
    };
    const onSubmit = handleSubmit(async (values) => {
        // Campos estruturais preservam a fonte de verdade do ciclo/projeto e do catálogo.
        // Mesmo que o DOM seja manipulado, a edição operacional não altera essa estrutura.
        const structuralValues = structuralContextLocked ? {
            nome_peca: peca?.nome_peca || values.nome_peca,
            ciclo_mensal_id: peca?.ciclo_mensal_id || "",
            projeto_id: peca?.projeto_id || "",
            cliente_id: peca?.cliente_id || selectedCycle?.cliente_id || selectedProject?.cliente_id || "",
            tipo_de_peca: peca?.tipo_de_peca || values.tipo_de_peca,
            ordem_da_peca: Number(peca?.ordem_da_peca ?? values.ordem_da_peca ?? 0),
            produto: peca?.produto ?? values.produto,
            controle_entregavel: peca?.controle_entregavel || values.controle_entregavel,
            quantidade_total: Math.max(1, Number(peca?.quantidade_total ?? values.quantidade_total ?? 1)),
        } : {};
        const payload = {
            ...values,
            ...structuralValues,
            cliente_id: structuralContextLocked
                ? structuralValues.cliente_id
                : values.cliente_id || selectedCycle?.cliente_id || selectedProject?.cliente_id || "",
            publicado: values.status_da_peca === "publicado" ? true : values.publicado,
        };
        const { id: _id, ...data } = payload;
        await savePeca.mutateAsync({ id: peca?.id, data });
        if (!isEditing) {
            reset(getPecaDefaultValues(undefined));
        }
        onOpenChange(false);
    });
    const handleDelete = async () => {
        if (!peca?.id)
            return;
        await deletePeca.mutateAsync(peca.id);
        setDeleteDialogOpen(false);
        onOpenChange(false);
    };
    const isBusy = savePeca.isPending || deletePeca.isPending;
    return (<>
      <BaseModal open={open} onOpenChange={onOpenChange} title={peca?.id ? "Editar entregável" : "Novo entregável"} description="Entregável operacional de ciclo ou projeto" className="max-w-3xl">
        <form onSubmit={onSubmit} className="space-y-6" noValidate>
          {structuralContextLocked ? (
            <div className="rounded-xl border border-next-cyan/20 bg-next-cyan/5 px-4 py-3 text-sm">
              <p className="font-semibold text-next-cyan">Contexto estrutural bloqueado</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Este entregável pertence a um {structuralOriginLabel}. Os campos em cinza vêm do ciclo, projeto ou catálogo e permanecem visíveis, mas não podem ser alterados aqui. Tema, canal, status, datas, responsável, progresso, links e legenda continuam editáveis.
              </p>
            </div>
          ) : null}

          {/* IA Buttons */}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setBriefingModalOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-next-purple/30 bg-next-purple/10 px-4 py-2 text-sm font-semibold text-next-purple hover:bg-next-purple/20 transition-colors"
            >
              <span>🪄</span> Organizar briefing com IA
            </button>
            <button
              type="button"
              onClick={() => setIaModalOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-next-pink/30 bg-next-pink/10 px-4 py-2 text-sm font-semibold text-next-pink hover:bg-next-pink/20 transition-colors"
            >
              <span>✨</span> Gerar conteúdo com IA
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField label="Nome do entregável" required error={errors.nome_peca?.message}>
              <input {...register("nome_peca")} readOnly={structuralContextLocked} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}/>
            </FormField>

            <FormField label="Tema / título" error={errors.tema_titulo?.message}>
              <input {...register("tema_titulo")} className={editableControlClassName}/>
            </FormField>

            <FormField label="Ciclo mensal" error={errors.ciclo_mensal_id?.message}>
              <select value={cicloId || ""} onChange={(event) => {
                setValue("ciclo_mensal_id", event.target.value, { shouldDirty: true });
                if (event.target.value) setValue("projeto_id", "", { shouldDirty: true });
              }} aria-disabled={structuralContextLocked} tabIndex={structuralContextLocked ? -1 : undefined} onPointerDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} onKeyDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}>
                <option value="">Sem ciclo</option>
                {ciclos.map((ciclo) => (<option key={ciclo.id} value={ciclo.id}>{ciclo.nome_ciclo}</option>))}
              </select>
            </FormField>

            <FormField label="Projeto One-Demand">
              <select value={projetoId || ""} onChange={(event) => {
                setValue("projeto_id", event.target.value, { shouldDirty: true });
                if (event.target.value) setValue("ciclo_mensal_id", "", { shouldDirty: true });
              }} aria-disabled={structuralContextLocked} tabIndex={structuralContextLocked ? -1 : undefined} onPointerDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} onKeyDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}>
                <option value="">Sem projeto</option>
                {projetos.map((projeto) => (<option key={projeto.id} value={projeto.id}>{projeto.nome_projeto}</option>))}
              </select>
            </FormField>

            <FormField label="Cliente" error={errors.cliente_id?.message}>
              <select {...register("cliente_id")} aria-disabled={structuralContextLocked} tabIndex={structuralContextLocked ? -1 : undefined} onPointerDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} onKeyDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}>
                <option value="">Selecionar...</option>
                {clientes.map((cliente) => (<option key={cliente.id} value={cliente.id}>
                    {cliente.nome}
                  </option>))}
              </select>
            </FormField>

            <FormField label="Canal" error={errors.canal?.message}>
              <select {...register("canal")} className={editableControlClassName}>
                {["Instagram", "TikTok", "YouTube", "Facebook", "LinkedIn", "Reels", "Stories", "Feed", "Outro"].map((item) => (<option key={item} value={item}>
                    {item}
                  </option>))}
              </select>
            </FormField>

            <FormField label="Tipo de entregável" error={errors.tipo_de_peca?.message}>
              <select {...register("tipo_de_peca")} aria-disabled={structuralContextLocked} tabIndex={structuralContextLocked ? -1 : undefined} onPointerDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} onKeyDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}>
                {["video_curto", "reels", "storytelling", "criativo_campanha", "video_institucional", "carrossel", "arte_estatica", "stories", "capa", "thumbnail", "foto", "outro"].map((item) => (<option key={item} value={item}>
                    {item}
                  </option>))}
              </select>
            </FormField>

            <FormField label="Status" error={errors.status_da_peca?.message}>
              <select {...register("status_da_peca")} className={editableControlClassName}>
                {PECA_STATUS_OPTIONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Prazo operacional" error={errors.prazo?.message}>
              <input type="date" {...register("prazo")} className={editableControlClassName}/>
              <p className="mt-1 text-xs text-muted-foreground">Data limite para o entregável ficar pronto.</p>
            </FormField>

            <FormField label="Publicação prevista" error={errors.data_publicacao_prevista?.message}>
              <input type="date" {...register("data_publicacao_prevista")} className={editableControlClassName}/>
              <p className="mt-1 text-xs text-muted-foreground">Data editorial planejada. Pode ficar em branco até o calendário ser definido.</p>
              {peca?.data_publicacao_real ? <p className="mt-1 text-xs text-green-400">Publicação real: {formatDateBR(peca.data_publicacao_real)}</p> : null}
            </FormField>

            <FormField label="Ordem" error={errors.ordem_da_peca?.message}>
              <input type="number" {...register("ordem_da_peca")} readOnly={structuralContextLocked} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}/>
            </FormField>

            <FormField label="Responsável operacional" required error={errors.responsavel_id?.message}>
              <Controller
                control={control}
                name="responsavel_id"
                render={({ field }) => (
                  <ResponsibleUserSelect resource="PecaConteudo" value={field.value} onChange={field.onChange} required disabled={isBusy} label="Responsável principal" />
                )}
              />
            </FormField>

            <FormField label="Produto" error={errors.produto?.message}>
              <input {...register("produto")} readOnly={structuralContextLocked} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}/>
            </FormField>

            <FormField label="Controle do entregável" error={errors.controle_entregavel?.message}>
              <select {...register("controle_entregavel")} aria-disabled={structuralContextLocked} tabIndex={structuralContextLocked ? -1 : undefined} onPointerDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} onKeyDown={(event) => {
                if (structuralContextLocked) event.preventDefault();
              }} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}>
                <option value="lote">Em lote</option>
                <option value="individual">Individual</option>
              </select>
            </FormField>

            <FormField label="Quantidade total" error={errors.quantidade_total?.message}>
              <input type="number" min="1" {...register("quantidade_total")} readOnly={structuralContextLocked} className={structuralContextLocked ? lockedControlClassName : editableControlClassName}/>
            </FormField>

            <FormField label="Quantidade concluída" error={errors.quantidade_concluida?.message}>
              <input type="number" min="0" max={Math.max(1, Number(watch("quantidade_total") || 1))} {...register("quantidade_concluida")} className={editableControlClassName}/>
              <p className="mt-1 text-xs text-muted-foreground">Atualize o progresso do lote sem criar um card para cada arquivo.</p>
            </FormField>

            <FormField label="Link dos brutos / takes / fotos" error={errors.link_brutos?.message} className="md:col-span-2">
              <input {...register("link_brutos")} placeholder="Pasta do Drive com material de origem" className={editableControlClassName} />
            </FormField>

            <FormField label="Link final / pasta de entrega" error={errors.link_do_arquivo?.message} className="md:col-span-2">
              <input {...register("link_do_arquivo")} placeholder="Arquivo ou pasta com os entregáveis finalizados" className={editableControlClassName} />
            </FormField>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pastas para produção e edição</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <DriveFolderLink
                url={selectionFolder.url}
                label="Material selecionado para edição"
                description="Takes escolhidos pelo videomaker na pasta física 03_PROJETOS."
                loading={ensureDrive.isPending}
                onCreate={!selectionFolder.url && selectedCliente?.id && selectedCycle?.id ? () => void handleEnsureDrive() : undefined}
                createLabel="Criar estrutura"
              />
              <DriveFolderLink
                url={fixedAssetsFolder.url}
                label="Ativos fixos do cliente"
                description="Logo, identidade visual e arquivos permanentes do cliente."
                loading={ensureDrive.isPending}
                onCreate={!fixedAssetsFolder.url && selectedCliente?.id && selectedCycle?.id ? () => void handleEnsureDrive() : undefined}
                createLabel="Criar estrutura"
              />
              <DriveFolderLink
                url={finalDeliverablesFolder.url}
                label="Entregáveis finalizados"
                description="Destino dos arquivos finais enviados pelo editor."
                loading={ensureDrive.isPending}
                onCreate={!finalDeliverablesFolder.url && selectedCliente?.id && selectedCycle?.id ? () => void handleEnsureDrive() : undefined}
                createLabel="Criar estrutura"
              />
              <DriveFolderLink
                url={destinationFolder.url || monthlyFolder.url}
                label={`Destino atual · ${destinationFolder.label || monthlyFolder.label}`}
                description="Destino sugerido conforme o status atual do entregável."
                loading={ensureDrive.isPending}
                onCreate={!destinationFolder.url && !monthlyFolder.url && selectedCliente?.id && selectedCycle?.id ? () => void handleEnsureDrive() : undefined}
                createLabel={effectiveCycle?.driveStructureStatus === "error" ? "Tentar novamente" : "Criar estrutura"}
              />
            </div>
          </div>

          <div className="space-y-3">
            <FormField label="Legenda pronta" error={errors.legenda_pronta?.message}>
              <textarea rows={4} {...register("legenda_pronta")} className={`${editableControlClassName} resize-none`}/>
            </FormField>

          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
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

      <OrganizarBriefingIAModal
        open={briefingModalOpen}
        onClose={() => setBriefingModalOpen(false)}
        onSave={({ briefingFormatado, prazo }) => {
          if (briefingFormatado) setFormValue("comentario_cliente", briefingFormatado, { shouldDirty: true });
          if (prazo && !watch("prazo")) setValue("prazo", prazo, { shouldDirty: true });
        }}
      />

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
