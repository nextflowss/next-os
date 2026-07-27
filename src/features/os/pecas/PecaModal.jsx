import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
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
import { getCycleDriveFolder, resolveDriveFolderForPiece } from "@/services/drive/driveFolders";

/** @typedef {import("zod").input<typeof pecaFormSchema> & { comentario_cliente?: string, prompt_ia?: string }} PecaFormValues */

export function PecaModal({ open, onOpenChange, peca, ciclos, clientes, tarefas = [], contratos = [], catalogo = [] }) {
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [iaModalOpen, setIaModalOpen] = useState(false);
    const [briefingModalOpen, setBriefingModalOpen] = useState(false);
    const [syncedCycle, setSyncedCycle] = useState(null);
    const savePeca = useSavePecaMutation();
    const deletePeca = useDeletePecaMutation();
    const ensureDrive = useEnsureDriveStructureMutation();
    const { register, handleSubmit, reset, watch, setValue, formState: { errors }, } = useForm({
        resolver: zodResolver(pecaFormSchema),
        defaultValues: getPecaDefaultValues(peca),
    });
    const watchFormValue = /** @type {import("react-hook-form").UseFormWatch<PecaFormValues>} */ (watch);
    const setFormValue = /** @type {import("react-hook-form").UseFormSetValue<PecaFormValues>} */ (setValue);
    // Depênda apenas do id para evitar reset indevido por re-render com o mesmo objeto
    useEffect(() => {
        reset(getPecaDefaultValues(peca));
    }, [peca?.id, reset]); // eslint-disable-line react-hooks/exhaustive-deps
    const cicloId = watch("ciclo_mensal_id");
    const clienteId = watch("cliente_id");
    const status = watch("status_da_peca");
    const selectedCycle = useMemo(() => ciclos.find((item) => item.id === cicloId) ?? null, [ciclos, cicloId]);
    const selectedCliente = useMemo(() => clientes.find((item) => item.id === (clienteId || selectedCycle?.cliente_id)) ?? null, [clientes, clienteId, selectedCycle]);
    const effectiveCycle = syncedCycle?.id === selectedCycle?.id ? { ...selectedCycle, ...syncedCycle } : selectedCycle;
    const pieceDriveContext = {
        ...peca,
        status_da_peca: watch("status_da_peca"),
        tipo_de_peca: watch("tipo_de_peca"),
    };
    const monthlyFolder = getCycleDriveFolder(effectiveCycle || {});
    const destinationFolder = resolveDriveFolderForPiece(pieceDriveContext, effectiveCycle || {});
    const selectedContrato = useMemo(() => contratos.find((item) => item.id === selectedCycle?.contrato_id) ?? null, [contratos, selectedCycle]);
    const selectedProduto = useMemo(() => catalogo.find((item) => item.id === selectedContrato?.produto_catalogo_id)?.nome_produto ?? null, [catalogo, selectedContrato]);
    useEffect(() => {
        if (selectedCycle?.cliente_id) {
            setValue("cliente_id", selectedCycle.cliente_id, { shouldDirty: true });
        }
    }, [selectedCycle, setValue]);
    useEffect(() => {
        setSyncedCycle(null);
    }, [selectedCycle?.id]);
    useEffect(() => {
        // se o status for "publicado", marcar o boolean publicado
        if (status === "publicado") {
            setValue("publicado", true, { shouldDirty: true });
        }
    }, [status, setValue]);
    const isEditing = Boolean(peca?.id);
    const handleEnsureDrive = async () => {
        if (!selectedCliente?.id || !selectedCycle?.id) return;
        const result = await ensureDrive.mutateAsync({
            clienteId: selectedCliente.id,
            cicloId: selectedCycle.id,
            mesReferencia: selectedCycle.mes_referencia,
        });
        if (result?.ciclo) setSyncedCycle({ ...selectedCycle, ...result.ciclo });
    };
    const onSubmit = handleSubmit(async (values) => {
        // preparar payload converte orcamento para número quando informado
        /** @type {Omit<typeof values, "orcamento"> & { orcamento?: string | number }} */
        const payload = {
            ...values,
            cliente_id: values.cliente_id || selectedCycle?.cliente_id || "",
            publicado: values.status_da_peca === "publicado" ? true : values.publicado,
        };
        if (payload.orcamento !== undefined && payload.orcamento !== "") {
            payload.orcamento = Number(payload.orcamento);
        }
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
      <BaseModal open={open} onOpenChange={onOpenChange} title={peca?.id ? "Editar peça" : "Nova peça"} description="Cadastro editorial do Next OS" className="max-w-3xl">
        <form onSubmit={onSubmit} className="space-y-6" noValidate>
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
            <FormField label="Nome da peça" required error={errors.nome_peca?.message}>
              <input {...register("nome_peca")} className={formControlClassName}/>
            </FormField>

            <FormField label="Tema / título" error={errors.tema_titulo?.message}>
              <input {...register("tema_titulo")} className={formControlClassName}/>
            </FormField>

            <FormField label="Ciclo mensal" error={errors.ciclo_mensal_id?.message}>
              <select {...register("ciclo_mensal_id")} className={formControlClassName}>
                <option value="">Selecionar...</option>
                {ciclos.map((ciclo) => (<option key={ciclo.id} value={ciclo.id}>
                    {ciclo.nome_ciclo}
                  </option>))}
              </select>
            </FormField>

            <FormField label="Cliente" error={errors.cliente_id?.message}>
              <select {...register("cliente_id")} className={formControlClassName}>
                <option value="">Selecionar...</option>
                {clientes.map((cliente) => (<option key={cliente.id} value={cliente.id}>
                    {cliente.nome}
                  </option>))}
              </select>
            </FormField>

            <FormField label="Canal" error={errors.canal?.message}>
              <select {...register("canal")} className={formControlClassName}>
                {["Instagram", "TikTok", "YouTube", "Facebook", "LinkedIn", "Reels", "Stories", "Feed", "Outro"].map((item) => (<option key={item} value={item}>
                    {item}
                  </option>))}
              </select>
            </FormField>

            <FormField label="Tipo de peça" error={errors.tipo_de_peca?.message}>
              <select {...register("tipo_de_peca")} className={formControlClassName}>
                {["video_curto", "reels", "carrossel", "arte_estatica", "stories", "capa", "thumbnail", "outro"].map((item) => (<option key={item} value={item}>
                    {item}
                  </option>))}
              </select>
            </FormField>

            <FormField label="Status" error={errors.status_da_peca?.message}>
              <select {...register("status_da_peca")} className={formControlClassName}>
                {PECA_STATUS_OPTIONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Prazo" error={errors.prazo?.message}>
              <input type="date" {...register("prazo")} className={formControlClassName}/>
            </FormField>

            <FormField label="Ordem" error={errors.ordem_da_peca?.message}>
              <input type="number" {...register("ordem_da_peca")} className={formControlClassName}/>
            </FormField>

            <FormField label="Responsável" error={errors.responsavel?.message}>
              <input {...register("responsavel")} className={formControlClassName}/>
            </FormField>

            <FormField label="Produto" error={errors.produto?.message}>
              <input {...register("produto")} className={formControlClassName}/>
            </FormField>

            <FormField label="Link do arquivo" error={errors.link_do_arquivo?.message} className="md:col-span-2">
              <input {...register("link_do_arquivo")} className={formControlClassName} />
              <p className="mt-1 text-xs text-muted-foreground">Use somente para um arquivo específico; as pastas abaixo são automáticas.</p>
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <DriveFolderLink
              url={monthlyFolder.url}
              label="Pasta mensal do ciclo"
              description={effectiveCycle?.mes_referencia || "Selecione um ciclo mensal."}
              loading={ensureDrive.isPending}
              onCreate={!monthlyFolder.url && selectedCliente?.id && selectedCycle?.id ? () => void handleEnsureDrive() : undefined}
              createLabel={effectiveCycle?.driveStructureStatus === "error" ? "Tentar novamente" : "Criar estrutura"}
            />
            <DriveFolderLink
              url={destinationFolder.url}
              label={`Destino sugerido · ${destinationFolder.label}`}
              description="A pasta é calculada pelo status e pelo tipo da peça."
              loading={ensureDrive.isPending}
              onCreate={!destinationFolder.url && selectedCliente?.id && selectedCycle?.id ? () => void handleEnsureDrive() : undefined}
              createLabel="Criar estrutura"
            />
          </div>

          {/* Campos adicionais para descrição, orçamento e tarefa relacionada */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField label="Descrição" error={errors.descricao?.message} className="md:col-span-2">
              <textarea rows={3} {...register("descricao")} className={`${formControlClassName} resize-none`} />
            </FormField>
            <FormField label="Orçamento" error={errors.orcamento?.message}>
              <input type="number" {...register("orcamento")} className={formControlClassName} />
            </FormField>
            <FormField label="Tarefa relacionada" error={errors.tarefa_id?.message}>
              <select {...register("tarefa_id")} className={formControlClassName}>
                <option value="">Selecionar...</option>
                {tarefas.map((tarefa) => (
                  <option key={tarefa.id} value={tarefa.id}>
                    {tarefa.titulo}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <div className="space-y-3">
            <FormField label="Legenda pronta" error={errors.legenda_pronta?.message}>
              <textarea rows={4} {...register("legenda_pronta")} className={`${formControlClassName} resize-none`}/>
            </FormField>

            <FormField label="Publicado" error={errors.publicado?.message}>
              <label className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground/70">
                <input type="checkbox" {...register("publicado")} className="accent-pink-500"/>
                Marcar como publicado
              </label>
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {peca?.id ? (<button type="button" onClick={() => setDeleteDialogOpen(true)} className="text-sm text-red-400 transition-colors hover:text-red-300" disabled={isBusy}>
                  Arquivar peça
                </button>) : null}
            </div>

            <div className="flex gap-3">
              <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60" disabled={isBusy}>
                Cancelar
              </button>

              <button type="submit" disabled={isBusy} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {savePeca.isPending ? "Salvando..." : "Salvar peça"}
              </button>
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
            <AlertDialogTitle>Arquivar peça?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Essa ação removerá a peça do board editorial.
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
