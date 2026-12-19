import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { restaurarCliente } from "@/commands/clientes/cliente.commands";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { clientDisplayName } from "@/lib/client-display";
import { getOperationalAccessScope } from "@/services/access/operational-cache";
import { clienteService } from "@/services/clientes/cliente.service";
import { unwrapCommandResult } from "@/services/core/command-result";

export function ArchivedClients({ empresaId, accessScope, search }) {
  const queryClient = useQueryClient();
  // Não usar o prefixo de clientes ativos: a conciliação da lista
  // operacional contém dados completos e não deve popular esta visão mínima.
  const queryKey = [...nextOsKeys.all, "clientes-arquivados", empresaId, accessScope];
  const { data, isPending, isError, refetch } = useQuery({
    queryKey,
    queryFn: () => clienteService.listNativeArchived({ empresaId, accessScope }),
    retry: false,
    gcTime: 0,
  });
  const [intent, setIntent] = useState(null);
  const saving = useRef(false);
  const restore = useMutation({
    retry: false,
    mutationFn: async (/** @type {{id: string, commandId: string}} */ { id, commandId }) => unwrapCommandResult(await restaurarCliente(
      id, {}, { empresaId, accessScope, commandId }
    )),
  });
  const records = (data || []).filter(row => clientDisplayName(row).toLowerCase().includes(search.trim().toLowerCase()));
  async function confirm() {
    if (!intent || saving.current || getOperationalAccessScope() !== accessScope) return;
    saving.current = true;
    try {
      const saved = await restore.mutateAsync(intent);
      if (getOperationalAccessScope() !== accessScope) return;
      // A consulta anterior à confirmação não pode trazer o cliente de volta para Arquivados.
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (getOperationalAccessScope() !== accessScope) return;
      queryClient.setQueryData(queryKey, current => (Array.isArray(current) ? current : []).filter(row => row.id !== saved.id));
      void queryClient.invalidateQueries({ queryKey, exact: true });
      void queryClient.invalidateQueries({ queryKey: nextOsKeys.clientes() });
      setIntent(null);
      toast.success("Cliente restaurado com sucesso.");
    } catch {
      // Mantém a referência da mesma tentativa se a confirmação se perder.
    } finally {
      saving.current = false;
    }
  }
  function start(record) {
    restore.reset();
    setIntent({ id: record.id, nome: clientDisplayName(record), commandId: "crm-restore:" + crypto.randomUUID() });
  }
  return (
    <section aria-label="Clientes arquivados" className="space-y-3">
      {isPending ? <LoadingBlock heightClassName="h-40" /> :
        isError ? <ErrorBlock message="Não foi possível carregar os clientes arquivados." onRetry={() => void refetch()} /> :
          !records.length ? <EmptyBlock message="Nenhum cliente arquivado encontrado." /> :
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {records.map(record => <li key={record.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span className="min-w-0 break-words text-sm font-semibold">{clientDisplayName(record)}</span>
                <button type="button" aria-label={`Restaurar cliente ${clientDisplayName(record)}`}
                  className="min-h-11 shrink-0 px-2 text-sm font-semibold text-next-cyan"
                  onClick={() => start(record)}>Restaurar</button>
              </li>)}
            </ul>}
      <AlertDialog open={Boolean(intent)} onOpenChange={open => { if (!open && !saving.current) setIntent(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restaurar cliente?</AlertDialogTitle>
            <AlertDialogDescription>{intent?.nome} voltará à lista do CRM com o status anterior.</AlertDialogDescription>
          </AlertDialogHeader>
          {restore.isError ? <p role="alert" className="text-sm text-red-400">{restore.error instanceof Error ?
            restore.error.message : "Restauração não confirmada. Tente novamente."}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restore.isPending}>Cancelar</AlertDialogCancel>
            <button type="button" disabled={restore.isPending}
              className="min-h-11 rounded-md bg-next-pink px-3 text-sm font-semibold text-white disabled:opacity-50"
              onClick={() => void confirm()}>{restore.isPending ? "Restaurando..." : "Confirmar restauração"}</button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
