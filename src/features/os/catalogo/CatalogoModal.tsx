import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  catalogoFormSchema,
  getCatalogoDefaultValues,
  type CatalogoFormValues,
} from "@/features/os/catalogo/catalogo.schema";
import {
  useDeleteCatalogoMutation,
  useSaveCatalogoMutation,
} from "@/hooks/next-os/useNextOS";
import type { Catalogo } from "@/types/next-os";

interface CatalogoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item?: Catalogo | null;
}

export function CatalogoModal({ open, onOpenChange, item }: CatalogoModalProps) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const saveCatalogo = useSaveCatalogoMutation();
  const deleteCatalogo = useDeleteCatalogoMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CatalogoFormValues>({
    resolver: zodResolver(catalogoFormSchema),
    defaultValues: getCatalogoDefaultValues(item),
  });

  useEffect(() => {
    reset(getCatalogoDefaultValues(item));
  }, [item, reset]);

  const onSubmit = handleSubmit(async (values) => {
    const { id: _id, ...data } = values;
    await saveCatalogo.mutateAsync({ id: item?.id, data });
    onOpenChange(false);
  });

  const handleDelete = async () => {
    if (!item?.id) return;
    await deleteCatalogo.mutateAsync(item.id);
    setDeleteDialogOpen(false);
    onOpenChange(false);
  };

  const isBusy = saveCatalogo.isPending || deleteCatalogo.isPending;

  return (
    <>
      <BaseModal
        open={open}
        onOpenChange={onOpenChange}
        title={item?.id ? "Editar produto" : "Novo produto"}
        description="Catálogo comercial do NEXT OS"
        className="max-w-3xl"
      >
        <form onSubmit={onSubmit} className="space-y-6" noValidate>
          <div className="space-y-3">
            {[
              { field: "nome_produto", label: "Nome do Produto", required: true },
              { field: "linha", label: "Linha" },
              { field: "tipo_contrato", label: "Tipo de Contrato" },
              { field: "faixa_preco_publica", label: "Faixa de Preço Pública" },
              { field: "resumo_comercial", label: "Resumo Comercial", textarea: true },
              { field: "beneficios_comerciais", label: "Benefícios Comerciais" },
              { field: "inclui", label: "Inclui", textarea: true },
              { field: "nao_inclui", label: "Não Inclui" },
              { field: "entrega_padrao", label: "Entrega Padrão" },
              { field: "ajustes", label: "Ajustes" },
              { field: "aprovacao", label: "Aprovação" },
              { field: "garantia", label: "Garantia" },
            ].map(({ field, label, required, textarea }) => (
              <FormField
                key={field}
                label={label}
                required={required}
                error={errors[field as keyof CatalogoFormValues]?.message as string | undefined}
              >
                {textarea ? (
                  <textarea rows={3} {...register(field as keyof CatalogoFormValues)} className={`${formControlClassName} resize-none`} />
                ) : (
                  <input {...register(field as keyof CatalogoFormValues)} className={formControlClassName} />
                )}
              </FormField>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Preço (R$)" error={errors.preco?.message}>
              <input type="number" step="0.01" {...register("preco")} className={formControlClassName} />
            </FormField>
            <FormField label="Mínimo meses" error={errors.minimo_meses?.message}>
              <input type="number" {...register("minimo_meses")} className={formControlClassName} />
            </FormField>
            <FormField label="Qtd vídeos" error={errors.qtd_videos?.message}>
              <input type="number" {...register("qtd_videos")} className={formControlClassName} />
            </FormField>
            <FormField label="Qtd artes IA" error={errors.qtd_artes_ia?.message}>
              <input type="number" {...register("qtd_artes_ia")} className={formControlClassName} />
            </FormField>
          </div>

          <div className="flex flex-wrap gap-4">
            {[
              { field: "visivel_no_site", label: "Visível no Site" },
              { field: "destaque_site", label: "Destaque no Site" },
              { field: "tem_trafego", label: "Tem Tráfego" },
              { field: "tem_relatorio", label: "Tem Relatório" },
              { field: "tem_check_semanal", label: "Tem Check Semanal" },
            ].map(({ field, label }) => (
              <label key={field} className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" {...register(field as keyof CatalogoFormValues)} className="h-4 w-4 accent-pink-500" />
                <span className="text-sm text-white/60">{label}</span>
              </label>
            ))}
          </div>

          <FormField label="Status" error={errors.status?.message}>
            <select {...register("status")} className={formControlClassName}>
              {["ativo", "inativo", "rascunho"].map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </FormField>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {item?.id ? (
                <button
                  type="button"
                  onClick={() => setDeleteDialogOpen(true)}
                  className="text-sm text-red-400 transition-colors hover:text-red-300"
                  disabled={isBusy}
                >
                  Excluir produto
                </button>
              ) : null}
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-white/60"
                disabled={isBusy}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saveCatalogo.isPending ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir produto?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/40">
              Essa ação removerá o produto do catálogo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-secondary text-white hover:bg-secondary/80">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 text-white hover:bg-red-500/90">
              {deleteCatalogo.isPending ? "Excluindo..." : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
