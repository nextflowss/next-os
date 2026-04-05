import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FileText } from "lucide-react";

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
  contratoFormSchema,
  getContratoDefaultValues,
  type ContratoFormValues,
} from "@/features/os/contratos/contrato.schema";
import { useDeleteContratoMutation, useSaveContratoMutation } from "@/hooks/next-os/useNextOS";
import type { Catalogo, Cliente, Contrato } from "@/types/next-os";

interface ContratoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contrato?: Contrato | null;
  clientes: Cliente[];
  catalogo: Catalogo[];
}

export function ContratoModal({ open, onOpenChange, contrato, clientes, catalogo }: ContratoModalProps) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const saveContrato = useSaveContratoMutation();
  const deleteContrato = useDeleteContratoMutation();

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
    watch,
    setValue,
    getValues,
  } = useForm<ContratoFormValues>({
    resolver: zodResolver(contratoFormSchema),
    defaultValues: getContratoDefaultValues(contrato),
  });

  useEffect(() => {
    reset(getContratoDefaultValues(contrato));
  }, [contrato, reset]);

  const selectedProductId = watch("produto_catalogo_id");
  const selectedClientId = watch("cliente_id");

  const selectedProduct = useMemo(
    () => catalogo.find((item) => item.id === selectedProductId) ?? null,
    [catalogo, selectedProductId],
  );

  const selectedClient = useMemo(
    () => clientes.find((item) => item.id === selectedClientId) ?? null,
    [clientes, selectedClientId],
  );

  const productField = register("produto_catalogo_id");

  const applyProductDefaults = (productId: string) => {
    productField.onChange({ target: { name: "produto_catalogo_id", value: productId } });

    const product = catalogo.find((item) => item.id === productId);
    const currentValues = getValues();

    setValue("valor_mensal", Number(currentValues.valor_mensal || 0) || Number(product?.preco || 0), { shouldDirty: true });
    setValue(
      "duracao_minima_meses",
      Number(currentValues.duracao_minima_meses || 0) || Number(product?.minimo_meses || 0) || 3,
      { shouldDirty: true },
    );
    setValue("sla_aprovacao", currentValues.sla_aprovacao || product?.aprovacao || "SLA 24h", {
      shouldDirty: true,
    });

    if (!currentValues.nome_contrato && product) {
      setValue("nome_contrato", [selectedClient?.nome, product.nome_produto].filter(Boolean).join(" - "), {
        shouldDirty: true,
      });
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    const { id: _id, ...payload } = values;
    await saveContrato.mutateAsync({ id: contrato?.id, data: payload });
    onOpenChange(false);
  });

  const handleDelete = async () => {
    if (!contrato?.id) return;
    await deleteContrato.mutateAsync(contrato.id);
    setDeleteDialogOpen(false);
    onOpenChange(false);
  };

  const isBusy = saveContrato.isPending || deleteContrato.isPending;

  return (
    <>
      <BaseModal
        open={open}
        onOpenChange={onOpenChange}
        title={contrato?.id ? "Editar contrato" : "Novo contrato"}
        description="Fluxo comercial → operacional do NEXT OS"
        className="max-w-2xl"
      >
        <form onSubmit={onSubmit} className="space-y-6" noValidate>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField label="Nome do contrato" required error={errors.nome_contrato?.message}>
              <input id="nome_contrato" {...register("nome_contrato")} className={formControlClassName} />
            </FormField>

            <FormField label="Código do contrato" error={errors.codigo_contrato?.message}>
              <input id="codigo_contrato" {...register("codigo_contrato")} className={formControlClassName} />
            </FormField>

            <FormField label="Cliente" required error={errors.cliente_id?.message}>
              <select id="cliente_id" {...register("cliente_id")} className={formControlClassName}>
                <option value="">Selecionar...</option>
                {clientes.map((cliente) => (
                  <option key={cliente.id} value={cliente.id}>
                    {cliente.nome}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Plano / produto" error={errors.produto_catalogo_id?.message}>
              <select
                id="produto_catalogo_id"
                value={selectedProductId ?? ""}
                onChange={(event) => applyProductDefaults(event.target.value)}
                className={formControlClassName}
              >
                <option value="">Selecionar...</option>
                {catalogo.map((produto) => (
                  <option key={produto.id} value={produto.id}>
                    {produto.nome_produto}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Status" error={errors.status_contrato?.message}>
              <select id="status_contrato" {...register("status_contrato")} className={formControlClassName}>
                {["proposta", "ativo", "pausado", "encerrado"].map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="SLA aprovação" error={errors.sla_aprovacao?.message}>
              <input id="sla_aprovacao" {...register("sla_aprovacao")} className={formControlClassName} />
            </FormField>

            <FormField label="Data de início" error={errors.data_inicio?.message}>
              <input id="data_inicio" type="date" {...register("data_inicio")} className={formControlClassName} />
            </FormField>

            <FormField label="Data final" error={errors.data_fim?.message}>
              <input id="data_fim" type="date" {...register("data_fim")} className={formControlClassName} />
            </FormField>

            <FormField label="Valor mensal (R$)" error={errors.valor_mensal?.message}>
              <input id="valor_mensal" type="number" step="0.01" {...register("valor_mensal")} className={formControlClassName} />
            </FormField>

            <FormField label="Verba de anúncio (R$)" error={errors.verba_anuncio?.message}>
              <input id="verba_anuncio" type="number" step="0.01" {...register("verba_anuncio")} className={formControlClassName} />
            </FormField>

            <FormField label="Duração mínima (meses)" error={errors.duracao_minima_meses?.message}>
              <input id="duracao_minima_meses" type="number" {...register("duracao_minima_meses")} className={formControlClassName} />
            </FormField>

            <FormField label="Renovação automática" error={errors.renovacao?.message}>
              <label className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-white/70">
                <input type="checkbox" {...register("renovacao")} className="accent-pink-500" />
                Renovação habilitada
              </label>
            </FormField>
          </div>

          <div className="space-y-3">
            <FormField label="Pasta do cliente / Drive" error={errors.link_pasta_cliente?.message}>
              <input id="link_pasta_cliente" {...register("link_pasta_cliente")} className={formControlClassName} />
            </FormField>

            <FormField label="Observações do contrato" error={errors.observacoes?.message}>
              <textarea id="observacoes" rows={3} {...register("observacoes")} className={`${formControlClassName} resize-none`} />
            </FormField>
          </div>

          {selectedProduct ? (
            <div className="rounded-2xl border border-border bg-secondary p-4">
              <div className="mb-2 flex items-center gap-2 text-next-cyan">
                <FileText className="h-4 w-4" />
                <p className="text-sm font-semibold">Resumo do plano selecionado</p>
              </div>

              <p className="text-sm text-white">{selectedProduct.nome_produto}</p>
              <p className="mt-1 line-clamp-2 text-xs text-white/40">
                {selectedProduct.resumo_comercial || selectedProduct.entrega_padrao || "Sem resumo cadastrado."}
              </p>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {contrato?.id ? (
                <button
                  type="button"
                  onClick={() => setDeleteDialogOpen(true)}
                  className="text-sm text-red-400 transition-colors hover:text-red-300"
                  disabled={isBusy}
                >
                  Excluir contrato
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
                {saveContrato.isPending ? "Salvando..." : "Salvar contrato"}
              </button>
            </div>
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir contrato?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/40">
              Essa ação não poderá ser desfeita. O contrato será removido do NEXT OS.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-secondary text-white hover:bg-secondary/80">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 text-white hover:bg-red-500/90">
              {deleteContrato.isPending ? "Excluindo..." : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
