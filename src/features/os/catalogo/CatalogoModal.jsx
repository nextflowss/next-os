import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@/components/ui/alert-dialog";
import { catalogoFormSchema, getCatalogoDefaultValues } from "@/features/os/catalogo/catalogo.schema";
import { useDeleteCatalogoMutation, useSaveCatalogoMutation } from "@/hooks/next-os/useNextOS";
export function CatalogoModal({ open, onOpenChange, item }) {
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const saveCatalogo = useSaveCatalogoMutation();
    const deleteCatalogo = useDeleteCatalogoMutation();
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
    const handleDelete = async () => {
        if (!item?.id)
            return;
        await deleteCatalogo.mutateAsync(item.id);
        setDeleteDialogOpen(false);
        onOpenChange(false);
    };
    const isBusy = saveCatalogo.isPending || deleteCatalogo.isPending;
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
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <FormField label="Preço (R$)" error={errors.preco?.message}><input type="number" step="0.01" {...register("preco")} className={formControlClassName}/></FormField>
            <FormField label="Mínimo meses" error={errors.minimo_meses?.message}><input type="number" {...register("minimo_meses")} className={formControlClassName}/></FormField>
            <FormField label="Qtd vídeos" error={errors.qtd_videos?.message}><input type="number" {...register("qtd_videos")} className={formControlClassName}/></FormField>
            <FormField label="Qtd artes IA" error={errors.qtd_artes_ia?.message}><input type="number" {...register("qtd_artes_ia")} className={formControlClassName}/></FormField>
            <FormField label="Duração máx (s)" error={errors.duracao_max_segundos?.message}><input type="number" {...register("duracao_max_segundos")} className={formControlClassName}/></FormField>
            <FormField label="Ordem site" error={errors.ordem_exibicao_site?.message}><input type="number" {...register("ordem_exibicao_site")} className={formControlClassName}/></FormField>
          </div>

          <div className="flex flex-wrap gap-4">
            {[{ field: "visivel_no_site", label: "Visível no Site" }, { field: "destaque_site", label: "Destaque no Site" }, { field: "tem_trafego", label: "Tem Tráfego" }, { field: "tem_relatorio", label: "Tem Relatório" }, { field: "tem_check_semanal", label: "Tem Check Semanal" }].map(({ field, label }) => (<label key={field} className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" {...register(field)} className="h-4 w-4 accent-pink-500"/>
                <span className="text-sm text-white/60">{label}</span>
              </label>))}
          </div>

          <FormField label="Status" error={errors.status?.message}>
            <select {...register("status")} className={formControlClassName}>
              {["ativo", "inativo", "rascunho"].map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </FormField>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>{item?.id ? <button type="button" onClick={() => setDeleteDialogOpen(true)} className="text-sm text-red-400 transition-colors hover:text-red-300" disabled={isBusy}>Excluir produto</button> : null}</div>
            <div className="flex gap-3">
              <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-white/60" disabled={isBusy}>Cancelar</button>
              <button type="submit" disabled={isBusy} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saveCatalogo.isPending ? "Salvando..." : "Salvar"}</button>
            </div>
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir produto?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/40">Essa ação removerá o produto do catálogo.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-secondary text-white hover:bg-secondary/80">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 text-white hover:bg-red-500/90">{deleteCatalogo.isPending ? "Excluindo..." : "Excluir"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>);
}