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
import { clienteFormSchema, getClienteDefaultValues, type ClienteFormValues } from "@/features/os/clientes/cliente.schema";
import { useDeleteClienteMutation, useSaveClienteMutation } from "@/hooks/next-os/useNextOS";
import type { Cliente } from "@/types/next-os";

interface ClienteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cliente?: Cliente | null;
}

export function ClienteModal({ open, onOpenChange, cliente }: ClienteModalProps) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const saveCliente = useSaveClienteMutation();
  const deleteCliente = useDeleteClienteMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ClienteFormValues>({
    resolver: zodResolver(clienteFormSchema),
    defaultValues: getClienteDefaultValues(cliente),
  });

  useEffect(() => {
    reset(getClienteDefaultValues(cliente));
  }, [cliente, reset]);

  const onSubmit = handleSubmit(async (values) => {
    const { id: _id, ...data } = values;
    await saveCliente.mutateAsync({ id: cliente?.id, data });
    onOpenChange(false);
  });

  const handleDelete = async () => {
    if (!cliente?.id) return;
    await deleteCliente.mutateAsync(cliente.id);
    setDeleteDialogOpen(false);
    onOpenChange(false);
  };

  const isBusy = saveCliente.isPending || deleteCliente.isPending;

  return (
    <>
      <BaseModal
        open={open}
        onOpenChange={onOpenChange}
        title={cliente?.id ? "Editar cliente" : "Novo cliente"}
        description="Leads e clientes do NEXT OS"
        className="max-w-lg"
      >
        <form onSubmit={onSubmit} className="space-y-6" noValidate>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            {[
              { field: "nome", label: "Nome", required: true },
              { field: "email", label: "E-mail", type: "email" },
              { field: "telefone_whatsapp", label: "Telefone / WhatsApp" },
              { field: "instagram", label: "Instagram" },
              { field: "site", label: "Site" },
              { field: "cidade", label: "Cidade" },
              { field: "responsavel_interno", label: "Responsável Interno" },
              { field: "origem_detalhada", label: "Origem Detalhada" },
            ].map(({ field, label, type, required }) => (
              <FormField
                key={field}
                label={label}
                required={required}
                error={errors[field as keyof ClienteFormValues]?.message as string | undefined}
              >
                <input type={type || "text"} {...register(field as keyof ClienteFormValues)} className={formControlClassName} />
              </FormField>
            ))}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <FormField label="Faturamento mensal" error={errors.faturamento_mensal?.message}>
                <select {...register("faturamento_mensal")} className={formControlClassName}>
                  <option value="">Selecionar...</option>
                  {[
                    "Até R$10.000",
                    "Entre R$10.000 a R$50.000",
                    "Entre R$50.000 a R$100.000",
                    "Entre R$100.000 a R$500.000",
                    "Acima de R$500.000",
                  ].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Investe em marketing" error={errors.investe_em_marketing?.message}>
                <select {...register("investe_em_marketing")} className={formControlClassName}>
                  <option value="">Selecionar...</option>
                  {[
                    "Ainda não",
                    "Sim, de R$500 a R$2.000 / mês",
                    "Sim, de R$2.000 a R$5.000 / mês",
                    "Sim, de R$5.000 a R$10.000 / mês",
                    "Sim, acima de R$10.000 / mês",
                  ].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>

            <FormField label="Status" error={errors.status?.message}>
              <select {...register("status")} className={formControlClassName}>
                {["lead", "ativo", "pausado", "encerrado"].map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Observações" error={errors.observacoes?.message}>
              <textarea rows={3} {...register("observacoes")} className={`${formControlClassName} resize-none`} />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {cliente?.id ? (
                <button
                  type="button"
                  onClick={() => setDeleteDialogOpen(true)}
                  className="text-sm text-red-400 transition-colors hover:text-red-300"
                  disabled={isBusy}
                >
                  Excluir cliente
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
                {saveCliente.isPending ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir cliente?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/40">
              Essa ação removerá o registro do CRM interno.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-secondary text-white hover:bg-secondary/80">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 text-white hover:bg-red-500/90">
              {deleteCliente.isPending ? "Excluindo..." : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
