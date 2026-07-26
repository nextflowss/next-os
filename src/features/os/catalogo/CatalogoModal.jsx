import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@/components/ui/alert-dialog";
import { catalogoFormSchema, getCatalogoDefaultValues } from "@/features/os/catalogo/catalogo.schema";
import { useArchiveCatalogoMutation, useRestoreCatalogoMutation, useSaveCatalogoMutation } from "@/hooks/next-os/useNextOS";
export function CatalogoModal({ open, onOpenChange, item }) {
    const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
    const saveCatalogo = useSaveCatalogoMutation();
    const archiveCatalogo = useArchiveCatalogoMutation();
    const restoreCatalogo = useRestoreCatalogoMutation();
    const { register, handleSubmit, reset, formState: { errors } } = useForm({
        resolver: zodResolver(catalogoFormSchema),
        defaultValues: getCatalogoDefaultValues(item),
    });
    // Depênda apenas do id para evitar reset indevido por re-render com o mesmo objeto
    useEffect(() => {
        reset(getCatalogoDefaultValues(item));
    }, [item?.id, reset]); // eslint-disable-line react-hooks/exhaustive-deps
    const isEditing = Boolean(item?.id);
    const onSubmit = handleSubmit(async (values) => {
        const { id: _id, ...data } = values;
        await saveCatalogo.mutateAsync({ id: item?.id, data });
        if (!isEditing) {
            reset(getCatalogoDefaultValues(undefined));
        }
        onOpenChange(false);
    });
    const handleArchive = async () => {
        if (!item?.id)
            return;
        const motivo = window.prompt("Motivo do arquivamento (opcional):", item.motivo_arquivamento || "");
        if (motivo === null)
            return;
        await archiveCatalogo.mutateAsync({ id: item.id, motivo });
        setArchiveDialogOpen(false);
        onOpenChange(false);
    };
    const handleRestore = async () => {
        if (!item?.id)
            return;
        await restoreCatalogo.mutateAsync(item.id);
        onOpenChange(false);
    };
    const isBusy = saveCatalogo.isPending || archiveCatalogo.isPending || restoreCatalogo.isPending;
    return (<>
      <BaseModal open={open} onOpenChange={onOpenChange} title={item?.id ? "Editar produto" : "Novo produto"} description="Catálogo comercial do Next OS" className="max-w-4xl">
        <form onSubmit={onSubmit} className="space-y-6" noValidate>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField label="Nome do Produto" required error={errors.nome_produto?.message}><input {...register("nome_produto")} className={formControlClassName}/></FormField>
            <FormField label="Slug" error={errors.slug?.message}><input {...register("slug")} className={formControlClassName}/></FormField>
            <FormField label="Linha" error={errors.linha?.message}><input {...register("linha")} className={formControlClassName}/></FormField>
            <FormField label="Tipo de contrato" error={errors.tipo_contrato?.message}><input {...register("tipo_contrato")} className={formControlClassName}/></FormField>
            <FormField label="Preço público resumo" error={errors.preco_publico_resumo?.message}><input {...register("preco_publico_resumo")} className={formControlClassName}/></FormField>
            <FormField label="Faixa de preço pública" error={errors.faixa_preco_publica?.message}><input {...register("faixa_preco_publica")} className={formControlClassName}/></FormField>
            <FormField label="Entrega padrão" error={errors.entrega_padrao?.message} className="md:col-span-2"><input {...register("entrega_padrao")} className={formControlClassName}/></FormField>
            <FormField label="Resumo comercial" error={errors.resumo_comercial?.message} className="md:col-span-2"><textarea rows={3} {...register("resumo_comercial")} className={`${formControlClassName} resize-none`}/></FormField>
            <FormField label="Benefícios comerciais" error={errors.beneficios_comerciais?.message} className="md:col-span-2"><textarea rows={3} {...register("beneficios_comerciais")} className={`${formControlClassName} resize-none`}/></FormField>
            <FormField label="Inclui" error={errors.inclui?.message}><textarea rows={3} {...register("inclui")} className={`${formControlClassName} resize-none`}/></FormField>
            <FormField label="Não inclui" error={errors.nao_inclui?.message}><textarea rows={3} {...register("nao_inclui")} className={`${formControlClassName} resize-none`}/></FormField>
            <FormField label="Ajustes" error={errors.ajustes?.message}><input {...register("ajustes")} className={formControlClassName}/></FormField>
            <FormField label="Aprovação" error={errors.aprovacao?.message}><input {...register("aprovacao")} className={formControlClassName}/></FormField>
            <FormField label="Garantia" error={errors.garantia?.message}><input {...register("garantia")} className={formControlClassName}/></FormField>
            <FormField label="Tipo de relatório" error={errors.relatorio_tipo?.message}><input {...register("relatorio_tipo")} className={formControlClassName}/></FormField>
            <FormField label="Descrição operacional" error={errors.descricao_operacional?.message} className="md:col-span-2"><textarea rows={2} {...register("descricao_operacional")} className={`${formControlClassName} resize-none`}/></FormField>
            <FormField label="Tarefas padrão" error={errors.tarefas_padrao?.message} className="md:col-span-2"><textarea rows={2} {...register("tarefas_padrao")} placeholder="JSON ou lista separada por ;" className={`${formControlClassName} resize-none`}/></FormField>
            <FormField label="Imagem capa site (URL)" error={errors.imagem_capa_site?.message} className="md:col-span-2"><input {...register("imagem_capa_site")} className={formControlClassName}/></FormField>
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <FormField label="Preço (R$)" error={errors.preco?.message}><input type="number" step="0.01" {...register("preco")} className={formControlClassName}/></FormField>
            <FormField label="Mínimo meses" error={errors.minimo_meses?.message}><input type="number" {...register("minimo_meses")} className={formControlClassName}/></FormField>
            <FormField label="Qtd vídeos" error={errors.qtd_videos?.message}><input type="number" {...register("qtd_videos")} className={formControlClassName}/></FormField>
            <FormField label="Qtd artes IA" error={errors.qtd_artes_ia?.message}><input type="number" {...register("qtd_artes_ia")} className={formControlClassName}/></FormField>
            <FormField label="Duração máx (s)" error={errors.duracao_max_segundos?.message}><input type="number" {...register("duracao_max_segundos")} className={formControlClassName}/></FormField>
            <FormField label="Ordem site" error={errors.ordem_exibicao_site?.message}><input type="number" {...register("ordem_exibicao_site")} className={formControlClassName}/></FormField>
            <FormField label="Prazo padrão (dias)" error={errors.prazo_padrao_dias?.message}><input type="number" {...register("prazo_padrao_dias")} className={formControlClassName}/></FormField>
            <FormField label="Qtd cards" error={errors.qtd_cards?.message}><input type="number" {...register("qtd_cards")} className={formControlClassName}/></FormField>
            <FormField label="Qtd stories" error={errors.qtd_stories?.message}><input type="number" {...register("qtd_stories")} className={formControlClassName}/></FormField>
            <FormField label="Qtd peças extras" error={errors.qtd_pecas_extras?.message}><input type="number" {...register("qtd_pecas_extras")} className={formControlClassName}/></FormField>
          </div>

          <FormField label="Regra financeira" error={errors.regra_financeira?.message}>
            <select {...register("regra_financeira")} className={formControlClassName}>
              <option value="">Selecionar...</option>
              <option value="assinatura_mensal">Assinatura mensal</option>
              <option value="50_50">50/50</option>
              <option value="a_vista">À vista</option>
            </select>
          </FormField>

          <div className="flex flex-wrap gap-4">
            {(/** @type {const} */ ([{ field: "visivel_no_site", label: "Visível no Site" }, { field: "destaque_site", label: "Destaque no Site" }, { field: "tem_trafego", label: "Tem Tráfego" }, { field: "tem_relatorio", label: "Tem Relatório" }, { field: "tem_check_semanal", label: "Tem Check Semanal" }, { field: "inclui_consultoria", label: "Inclui Consultoria" }, { field: "inclui_story_sazonal", label: "Inclui Story Sazonal" }])).map(({ field, label }) => (<label key={field} className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" {...register(field)} className="h-4 w-4 accent-pink-500"/>
                <span className="text-sm text-white/60">{label}</span>
              </label>))}
          </div>

          <FormField label="Status" error={errors.status?.message}>
            <select {...register("status")} className={formControlClassName}>
              {["ativo", "inativo", "interno", "rascunho"].map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </FormField>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>{item?.id ? (item.arquivado === true
              ? <button type="button" onClick={handleRestore} className="text-sm text-next-cyan transition-colors hover:text-next-cyan/80" disabled={isBusy}>Restaurar produto</button>
              : <button type="button" onClick={() => setArchiveDialogOpen(true)} className="text-sm text-amber-400 transition-colors hover:text-amber-300" disabled={isBusy}>Arquivar produto</button>) : null}</div>
            <div className="flex gap-3">
              <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-white/60" disabled={isBusy}>Cancelar</button>
              <button type="submit" disabled={isBusy} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saveCatalogo.isPending ? "Salvando..." : "Salvar"}</button>
            </div>
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={archiveDialogOpen} onOpenChange={setArchiveDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar produto?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/40">O produto sairá das listagens ativas e poderá ser restaurado.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-secondary text-white hover:bg-secondary/80">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleArchive} className="bg-amber-500 text-white hover:bg-amber-500/90">{archiveCatalogo.isPending ? "Arquivando..." : "Arquivar"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>);
}
