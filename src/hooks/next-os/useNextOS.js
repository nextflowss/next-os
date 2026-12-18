import { useCallback, useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { arquivarProdutoOferta, atualizarProdutoOferta, criarProdutoOferta, restaurarProdutoOferta } from "@/commands/catalogo/catalogo.commands";
import { arquivarCliente, atualizarCliente, criarCliente } from "@/commands/clientes/cliente.commands";
import { atualizarContrato, criarContrato, excluirContratoPermanentemente } from "@/commands/contratos/contrato.commands";
import { alterarPublicacaoPeca, arquivarPeca, atualizarPeca, criarPeca } from "@/commands/producao/peca.commands";
import { gerarTarefasDaPeca } from "@/commands/producao/tarefa.commands";
import { getDashboardDataScope } from "@/features/os/dashboard/production-dashboard";
import { normalizePecaStatusRecord } from "@/features/os/pecas/peca.schema";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { getDeliverablesLoadingState } from "@/hooks/next-os/deliverablesLoadingState";
import { createCycleFlowFromContract, createFinancialScheduleForContract, getCurrentMonthRef, getLastDayOfMonth, getNextContractCode, humanMonthRef, seedCatalogDefaults, syncClientStatusById, } from "@/lib/nextos";
import { unwrapCommandResult } from "@/services/core/command-result";
import { driveService } from "@/services/drive/drive.service";
import { productionStateService } from "@/services/producao/production-state.service";
import { activateContractFlow } from "@/services/contratos/contract-activation.service";
import { contractFinancialSchedulePatch, shouldReconcileContractFinancialSchedule } from "@/services/contratos/contract-financial-schedule";
import { accessService, authorizedDataService } from "@/services/access/access.service";
import { conversaIAService } from "@/services/ia/conversa-ia.service";
import { useAuth } from "@/lib/AuthContext";
import { appParams } from "@/lib/app-params";

/** @typedef {Record<string, unknown>} EntityPayload */
/** @typedef {{ id?: string, data: EntityPayload }} SaveMutationVariables */
/** @typedef {{ id?: string, data: EntityPayload & { codigo_contrato?: string }, silent?: boolean }} SaveContratoMutationVariables */
/** @typedef {{ id: string, clientId?: string }} DeleteContratoMutationVariables */
/** @typedef {{ contractId: string, monthRef?: string, startDate?: string, endDate?: string, dueDate?: string, allowPeriodOverwrite?: boolean, overwriteTasks?: boolean, responsavelId?: string, responsaveisIds?: string[], taskAssignments?: Record<string, string>, prepareDrive?: boolean }} OpenContractCycleMutationVariables */
/** @typedef {{ contractId: string, monthRef?: string, dueDate?: string, responsavelId?: string, responsaveisIds?: string[] }} ActivateContractMutationVariables */
/** @typedef {{ id: string, publicado?: boolean, status_da_peca?: string }} TogglePublishedPecaMutationVariables */
/** @typedef {{ id: string, visivel_no_site?: boolean }} ToggleCatalogoVisibilityMutationVariables */

function getErrorMessage(error) {
    if (error instanceof Error)
        return error.message;
    return "Ocorreu um erro inesperado.";
}
function invalidate(queryClient, keys) {
    // A confirmação da ação não deve ficar bloqueada esperando revalidação de tela.
    // As queries são atualizadas em segundo plano; mutações críticas usam cache otimista
    // e fazem rollback se o servidor rejeitar a operação.
    void Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

function optimisticId(prefix) {
    return `optimistic-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
export function useClientes(enabled = true, recheckOnMount = false) {
    return useQuery({ queryKey: nextOsKeys.clientes(), queryFn: async () => (await authorizedDataService.listResource("Cliente", "-created_date")).filter((item) => item.arquivado !== true), enabled, ...(recheckOnMount ? { refetchOnMount: /** @type {const} */ ("always") } : {}) });
}
export function useContratos(enabled = true, includeArchived = false) {
    return useQuery({
        queryKey: nextOsKeys.contratos(includeArchived ? "todos" : "ativos"),
        queryFn: async () => {
            const rows = await authorizedDataService.listResource("Contrato", "-created_date");
            return includeArchived ? rows : rows.filter((item) => item.arquivado !== true);
        },
        enabled,
    });
}
export function useCiclosMensais(enabled = true) {
    return useQuery({ queryKey: nextOsKeys.ciclos(), queryFn: async () => (await authorizedDataService.listResource("CicloMensal", "-created_date")).filter((item) => item.arquivado !== true), enabled });
}
export function useProjetos(enabled = true) {
    return useQuery({ queryKey: nextOsKeys.projetos(), queryFn: async () => (await authorizedDataService.listResource("Projeto", "-created_date")).filter((item) => item.arquivado !== true), enabled });
}
export function usePecas(enabled = true) {
    return useQuery({
        queryKey: nextOsKeys.pecas(),
        enabled,
        queryFn: async () => {
            const pecas = await authorizedDataService.listResource("PecaConteudo", "ordem_da_peca");
            return pecas.filter((item) => item.arquivado !== true).map(normalizePecaStatusRecord);
        },
    });
}
export function useTarefas(enabled = true) {
    return useQuery({ queryKey: nextOsKeys.tarefas(), enabled, queryFn: async () => (await authorizedDataService.listResource("Tarefa", "ordem")).filter((item) => item.arquivado !== true) });
}
export function useTimeEntries(month = "", enabled = true) {
    return useQuery({
        queryKey: nextOsKeys.apontamentosHora(month || "todos"),
        enabled,
        queryFn: () => authorizedDataService.listTimeEntries({ month }),
        staleTime: 60_000,
    });
}
export function useAgenda() {
    return useQuery({ queryKey: nextOsKeys.agenda(), queryFn: async () => (await authorizedDataService.listResource("Agenda", "data")).filter((item) => item.arquivado !== true && item.status !== "cancelado") });
}
export function useResponsibleDirectory(resource) {
    return useQuery({
        queryKey: nextOsKeys.responsibleDirectory(resource),
        queryFn: () => accessService.listResponsibleDirectory(resource),
        // Responsáveis mudam pouco; manter o diretório quente evita seletores
        // voltarem para "Carregando..." a cada modal/navegação.
        staleTime: 10 * 60_000,
        gcTime: 30 * 60_000,
    });
}
export function useConversasIA(tipo = "roteiro") {
    return useQuery({
        queryKey: nextOsKeys.conversas(tipo),
        queryFn: async () => (await conversaIAService.filter({ tipo }, "-data_ultima_interacao", 500))
            .filter((item) => item.status !== "excluida"),
    });
}
export function useCatalogo(enabled = true) {
    return useQuery({ queryKey: nextOsKeys.catalogo(), queryFn: () => authorizedDataService.listResource("Catalogo", "-created_date"), enabled });
}
export function useFinanceiro(enabled = true) {
    return useQuery({ queryKey: nextOsKeys.financeiro(), queryFn: async () => (await authorizedDataService.listResource("Financeiro", "-created_date")).filter((item) => item.arquivado !== true), enabled });
}
export function useTrabalhos() {
    return useQuery({
        queryKey: nextOsKeys.trabalhos(),
        queryFn: async () => (await authorizedDataService.listResource("Trabalho", "-created_date")).filter((item) => item.arquivado !== true),
    });
}
export function useSaveContratoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {SaveContratoMutationVariables} */
            { id, data }
        ) => {
            if (id) {
                const previous = await authorizedDataService.getRecord("Contrato", id);
                const candidate = { ...previous, ...data, id };
                const shouldReconcileFinancial = shouldReconcileContractFinancialSchedule(previous, candidate);
                const updated = unwrapCommandResult(await atualizarContrato(id, data));
                if (updated.cliente_id) void syncClientStatusById(updated.cliente_id);

                if (!shouldReconcileFinancial) return updated;

                try {
                    const client = updated.cliente_id
                        ? await authorizedDataService.getRecord("Cliente", updated.cliente_id).catch(() => null)
                        : null;
                    const reconciliation = await createFinancialScheduleForContract({
                        contract: updated,
                        client,
                        product: null,
                    });
                    return { ...updated, __financialReconciliation: reconciliation };
                } catch (error) {
                    let restored = false;
                    try { unwrapCommandResult(await atualizarContrato(id, contractFinancialSchedulePatch(previous))); restored = true; } catch { /* report uncertainty */ }
                    void invalidate(queryClient, [nextOsKeys.contratos(), nextOsKeys.financeiro(), nextOsKeys.clientes()]);
                    throw new Error(`Não foi possível confirmar a reconciliação das cobranças. ${restored ? "Campos do contrato restaurados; confira o Financeiro antes de repetir." : "Restauração do contrato não confirmada; confira contrato e Financeiro antes de repetir."} ${getErrorMessage(error)}`);
                }
            }
            const codigo_contrato = data.codigo_contrato || (await getNextContractCode());
            const created = unwrapCommandResult(await criarContrato({ ...data, codigo_contrato }));
            if (created.cliente_id) void syncClientStatusById(created.cliente_id);
            return created;
        },
        onMutate: ({ id, data }) => {
            const key = nextOsKeys.contratos();
            const previous = queryClient.getQueryData(key);
            const tempId = id || optimisticId("contrato");
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => {
                if (id) return current.map((item) => item.id === id ? { ...item, ...data, id } : item);
                return [...current, { ...data, id: tempId, __optimistic: true }];
            });
            return { previous, tempId };
        },
        onSuccess: (saved, variables, context) => {
            const key = nextOsKeys.contratos();
            const { __financialReconciliation: financialReconciliation, ...savedRecord } = saved || {};
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((item) => (
                item.id === (variables.id || context?.tempId) ? { ...item, ...savedRecord, __optimistic: false } : item
            )));
            invalidate(queryClient, [
                nextOsKeys.contratos(),
                nextOsKeys.ciclos(),
                nextOsKeys.tarefas(),
                nextOsKeys.financeiro(),
                nextOsKeys.clientes(),
            ]);
            if (!variables.silent) {
                if (financialReconciliation?.manualRequired) {
                    toast.warning("Contrato atualizado. As cobranças automáticas antigas foram removidas; a nova condição personalizada exige lançamento manual do saldo.");
                } else if (financialReconciliation) {
                    toast.success("Contrato e cobranças atualizados com sucesso.");
                } else {
                    toast.success(variables.id ? "Contrato atualizado com sucesso." : "Contrato criado com sucesso.");
                }
            }
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.contratos(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useDeleteContratoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {DeleteContratoMutationVariables} */
            { id, clientId }
        ) => {
            unwrapCommandResult(await excluirContratoPermanentemente(id));
            if (clientId) void syncClientStatusById(clientId);
            return true;
        },
        onMutate: ({ id }) => {
            const key = nextOsKeys.contratos();
            const previous = queryClient.getQueryData(key);
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.filter((item) => item.id !== id));
            return { previous };
        },
        onSuccess: () => {
            invalidate(queryClient, [
                nextOsKeys.contratos(),
                nextOsKeys.ciclos(),
                nextOsKeys.tarefas(),
                nextOsKeys.financeiro(),
                nextOsKeys.clientes(),
            ]);
            toast.success("Contrato excluído permanentemente.");
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.contratos(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useActivateContractMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (/** @type {ActivateContractMutationVariables} */ variables) => activateContractFlow(variables),
        onSuccess: async (result) => {
            invalidate(queryClient, [
                nextOsKeys.contratos(),
                nextOsKeys.clientes(),
                nextOsKeys.ciclos(),
                nextOsKeys.projetos(),
                nextOsKeys.financeiro(),
            ]);
            toast.success(result?.kind === "ciclo"
                ? "Contrato ativado. Financeiro e ciclo preparados."
                : "Contrato ativado. Financeiro e projeto preparados.");
            if (result?.clientSyncWarning) toast.warning(result.clientSyncWarning);
            if (result?.driveWarning?.message) toast.warning(result.driveWarning.message);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}

export function useOpenContractCycleMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {OpenContractCycleMutationVariables} */
            { contractId, monthRef = getCurrentMonthRef(), startDate = "", endDate = "", dueDate, allowPeriodOverwrite = false, overwriteTasks = false, responsavelId = "", responsaveisIds = [], taskAssignments = {}, prepareDrive = false, }
        ) => createCycleFlowFromContract({
            contractId,
            monthRef,
            startDate,
            endDate,
            allowPeriodOverwrite,
            dueDate: dueDate ?? endDate ?? getLastDayOfMonth(monthRef),
            overwriteTasks,
            responsavelId,
            responsaveisIds,
            taskAssignments,
            prepareDrive,
        }),
        onSuccess: (result) => {
            void invalidate(queryClient, [
                nextOsKeys.contratos(),
                nextOsKeys.ciclos(),
                nextOsKeys.tarefas(),
                nextOsKeys.financeiro(),
                nextOsKeys.pecas(),
                nextOsKeys.clientes(),
            ]);
            toast.success(result?.existed ? "Ciclo atualizado." : "Ciclo criado.");
            if (result?.driveWarning) toast.warning(result.driveWarning.message);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useSavePecaMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {SaveMutationVariables} */
            { id, data }
        ) => {
            const result = id ? await atualizarPeca(id, data) : await criarPeca(data);
            return { ...unwrapCommandResult(result), __commandWarnings: result.meta?.warnings || [] };
        },
        onMutate: ({ id, data }) => {
            const key = nextOsKeys.pecas();
            const previous = queryClient.getQueryData(key);
            const tempId = id || optimisticId("peca");
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => {
                if (id) {
                    return current.map((item) => item.id === id
                        ? normalizePecaStatusRecord({ ...item, ...data, id })
                        : item);
                }
                return [...current, normalizePecaStatusRecord({ ...data, id: tempId, __optimistic: true })];
            });
            return { previous, tempId };
        },
        onSuccess: (saved, variables, context) => {
            const key = nextOsKeys.pecas();
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((item) => (
                item.id === (variables.id || context?.tempId)
                    ? normalizePecaStatusRecord({ ...item, ...saved, __optimistic: false })
                    : item
            )));
            invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos(), nextOsKeys.clientes()]);
            toast.success(variables.id ? "Entregável atualizado com sucesso." : "Entregável criado com sucesso.");
            for (const warning of saved?.__commandWarnings || []) toast.warning(warning);
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.pecas(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useDeletePecaMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {string} */ pecaId) => {
            const result = await arquivarPeca(pecaId);
            return { ...unwrapCommandResult(result), __commandWarnings: result.meta?.warnings || [] };
        },
        onMutate: (pecaId) => {
            const key = nextOsKeys.pecas();
            const previous = queryClient.getQueryData(key);
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.filter((item) => item.id !== pecaId));
            return { previous };
        },
        onSuccess: (archived) => {
            invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos(), nextOsKeys.clientes()]);
            toast.success("Entregável excluído com sucesso.");
            for (const warning of archived?.__commandWarnings || []) toast.warning(warning);
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.pecas(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useTogglePublishedPecaMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {TogglePublishedPecaMutationVariables} */ peca) => {
            // quando marcar como publicado: status_da_peca vira "publicado";
            // ao desmarcar, regride para "aprovado"
            const result = await alterarPublicacaoPeca(peca.id, peca.status_da_peca !== "publicado");
            return { ...unwrapCommandResult(result), __commandWarnings: result.meta?.warnings || [] };
        },
        onMutate: (peca) => {
            const key = nextOsKeys.pecas();
            const previous = queryClient.getQueryData(key);
            const nextStatus = peca.status_da_peca === "publicado" ? "aprovado" : "publicado";
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((item) => (
                item.id === peca.id
                    ? normalizePecaStatusRecord({ ...item, status_da_peca: nextStatus, publicado: nextStatus === "publicado" })
                    : item
            )));
            return { previous };
        },
        onSuccess: (updated) => {
            const key = nextOsKeys.pecas();
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((item) => (
                item.id === updated.id ? normalizePecaStatusRecord({ ...item, ...updated }) : item
            )));
            invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos()]);
            toast.success("Status do entregável atualizado.");
            for (const warning of updated?.__commandWarnings || []) toast.warning(warning);
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.pecas(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useSaveCatalogoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {SaveMutationVariables} */
            { id, data }
        ) => {
            const result = id
                ? await atualizarProdutoOferta(id, data)
                : await criarProdutoOferta(data);
            return unwrapCommandResult(result);
        },
        onMutate: ({ id, data }) => {
            const key = nextOsKeys.catalogo();
            const previous = queryClient.getQueryData(key);
            const tempId = id || optimisticId("catalogo");
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => {
                if (id) return current.map((item) => item.id === id ? { ...item, ...data, id } : item);
                return [...current, { ...data, id: tempId, __optimistic: true }];
            });
            return { previous, tempId };
        },
        onSuccess: (saved, variables, context) => {
            const key = nextOsKeys.catalogo();
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((item) => (
                item.id === (variables.id || context?.tempId) ? { ...item, ...saved, __optimistic: false } : item
            )));
            invalidate(queryClient, [nextOsKeys.catalogo(), ["catalogo-publico"]]);
            toast.success(variables.id ? "Produto atualizado com sucesso." : "Produto criado com sucesso.");
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.catalogo(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useSeedCatalogoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => seedCatalogDefaults(),
        onSuccess: async (result) => {
            invalidate(queryClient, [nextOsKeys.catalogo(), ["catalogo-publico"]]);
            toast.success(`Catálogo sincronizado. ${result.created.length} criados e ${result.updated.length} atualizados.`);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useArchiveCatalogoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {{ id: string, motivo?: string }} */ archive) => unwrapCommandResult(await arquivarProdutoOferta(archive.id, archive.motivo)),
        onMutate: (archive) => {
            const key = nextOsKeys.catalogo();
            const previous = queryClient.getQueryData(key);
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((item) => (
                item.id === archive.id ? { ...item, arquivado: true, motivo_arquivamento: archive.motivo || item.motivo_arquivamento } : item
            )));
            return { previous };
        },
        onSuccess: () => {
            invalidate(queryClient, [nextOsKeys.catalogo(), ["catalogo-publico"]]);
            toast.success("Produto arquivado com sucesso.");
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.catalogo(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useRestoreCatalogoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {string} */ catalogoId) => unwrapCommandResult(await restaurarProdutoOferta(catalogoId)),
        onMutate: (catalogoId) => {
            const key = nextOsKeys.catalogo();
            const previous = queryClient.getQueryData(key);
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((item) => (
                item.id === catalogoId ? { ...item, arquivado: false, motivo_arquivamento: "" } : item
            )));
            return { previous };
        },
        onSuccess: () => {
            invalidate(queryClient, [nextOsKeys.catalogo(), ["catalogo-publico"]]);
            toast.success("Produto restaurado com sucesso.");
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.catalogo(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useToggleCatalogoVisibilityMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {ToggleCatalogoVisibilityMutationVariables} */ item) => unwrapCommandResult(await atualizarProdutoOferta(item.id, { visivel_no_site: !item.visivel_no_site })),
        onMutate: (item) => {
            const key = nextOsKeys.catalogo();
            const previous = queryClient.getQueryData(key);
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((product) => (
                product.id === item.id ? { ...product, visivel_no_site: !item.visivel_no_site } : product
            )));
            return { previous };
        },
        onSuccess: (updated) => {
            queryClient.setQueryData(nextOsKeys.catalogo(), (/** @type {any[]} */ current = []) => current.map((product) => (
                product.id === updated.id ? { ...product, ...updated } : product
            )));
            invalidate(queryClient, [nextOsKeys.catalogo(), ["catalogo-publico"]]);
            toast.success("Visibilidade atualizada.");
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.catalogo(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useSaveClienteMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {SaveMutationVariables & { commandId?: string, expectedRevision?: string }} */
            { id, data, commandId, expectedRevision }
        ) => {
            const result = id
                ? await atualizarCliente(id, data, {}, commandId, expectedRevision)
                : await criarCliente(data, {}, commandId);
            return unwrapCommandResult(result);
        },
        onMutate: ({ id, data }) => {
            // A versioned native update stays uncommitted in the UI until the server confirms it.
            // In particular, a conflict from an outdated form must not restore an old snapshot over newer cache data.
            if (id && appParams.nativeSession === true) return {};
            const key = nextOsKeys.clientes();
            const previous = queryClient.getQueryData(key);
            const tempId = id || optimisticId("cliente");
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => {
                if (id) return current.map((item) => item.id === id ? { ...item, ...data, id } : item);
                return [...current, { ...data, id: tempId, __optimistic: true }];
            });
            return { previous, tempId };
        },
        onSuccess: (saved, variables, context) => {
            const key = nextOsKeys.clientes();
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.map((item) => (
                item.id === (variables.id || context?.tempId) ? { ...item, ...saved, __optimistic: false } : item
            )));
            invalidate(queryClient, [nextOsKeys.clientes()]);
            toast.success(variables.id ? "Cliente atualizado com sucesso." : "Cliente criado com sucesso.");
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.clientes(), context.previous);
            if (appParams.nativeSession === true && ["CRM_VERSION_CONFLICT", "CRM_VERSION_REQUIRED"].includes(error?.code)) {
                invalidate(queryClient, [nextOsKeys.clientes()]);
                return; // The open form explains the conflict without discarding its inputs.
            }
            toast.error(getErrorMessage(error));
        },
    });
}
export function useDeleteClienteMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {string} */ clienteId) => unwrapCommandResult(await arquivarCliente(clienteId)),
        onMutate: (clienteId) => {
            const key = nextOsKeys.clientes();
            const previous = queryClient.getQueryData(key);
            queryClient.setQueryData(key, (/** @type {any[]} */ current = []) => current.filter((item) => item.id !== clienteId));
            return { previous };
        },
        onSuccess: () => {
            invalidate(queryClient, [nextOsKeys.clientes(), nextOsKeys.contratos(), nextOsKeys.ciclos()]);
            toast.success("Cliente excluído com sucesso.");
        },
        onError: (error, _variables, context) => {
            if (context?.previous) queryClient.setQueryData(nextOsKeys.clientes(), context.previous);
            toast.error(getErrorMessage(error));
        },
    });
}
export function useGeneratePieceTasksMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: gerarTarefasDaPeca,
        onSuccess: async (result) => {
            invalidate(queryClient, [nextOsKeys.tarefas(), nextOsKeys.ciclos()]);
            const createdCount = result?.created?.length || 0;
            toast.success(createdCount > 0 ? `${createdCount} tarefa(s) criada(s).` : "As tarefas do entregável já estavam completas.");
            if (result?.warning) toast.warning(result.warning);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useRecalculatePieceStatusMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {string} */ pieceId) => {
            const preview = await productionStateService.preview("piece", pieceId);
            if (preview.wouldChange && !window.confirm(`O status será alterado de ${preview.currentStatus} para ${preview.automaticStatus}. Continuar?`)) {
                return { cancelled: true, preview };
            }
            return productionStateService.recalculatePiece(pieceId, { reason: "manual_piece_reconciliation" });
        },
        onSuccess: async (result) => {
            if (result?.cancelled) return;
            invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos(), nextOsKeys.tarefas()]);
            toast.success("Status do entregável recalculado.");
            for (const warning of result?.warnings || []) toast.warning(warning);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useResumePieceAutomaticStatusMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (/** @type {string} */ pieceId) => productionStateService.resumeAutomaticStatus("piece", pieceId),
        onSuccess: async (result) => {
            invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos(), nextOsKeys.tarefas()]);
            toast.success("Status automático retomado.");
            for (const warning of result?.warnings || []) toast.warning(warning);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useRecalculateCycleStatusMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {string} */ cycleId) => {
            const preview = await productionStateService.preview("cycle", cycleId);
            if (preview.wouldChange && !window.confirm(`O status será alterado de ${preview.currentStatus} para ${preview.automaticStatus}. Continuar?`)) {
                return { cancelled: true, preview };
            }
            return productionStateService.recalculateCycleGraph(cycleId, { reason: "manual_cycle_reconciliation" });
        },
        onSuccess: async (result) => {
            if (result?.cancelled) return;
            invalidate(queryClient, [nextOsKeys.ciclos(), nextOsKeys.pecas(), nextOsKeys.tarefas()]);
            toast.success("Status do ciclo recalculado.");
            for (const warning of result?.warnings || []) toast.warning(warning);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useEnsureDriveStructureMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (/** @type {{ clienteId?: string, cicloId?: string, projetoId?: string, mesReferencia?: string, silentError?: boolean }} */ variables) => driveService.ensureClientStructure(variables),
        onSuccess: async (result, variables) => {
            if (result?.cliente) {
                queryClient.setQueryData(nextOsKeys.clientes(), (/** @type {any[]} */ current = []) => current.map((cliente) => (
                    cliente.id === variables.clienteId ? { ...cliente, ...result.cliente } : cliente
                )));
            }
            if (result?.ciclo && variables.cicloId) {
                queryClient.setQueryData(nextOsKeys.ciclos(), (/** @type {any[]} */ current = []) => current.map((ciclo) => (
                    ciclo.id === variables.cicloId ? { ...ciclo, ...result.ciclo } : ciclo
                )));
            }
            if (result?.projeto && variables.projetoId) {
                queryClient.setQueryData(nextOsKeys.projetos(), (/** @type {any[]} */ current = []) => current.map((projeto) => (
                    projeto.id === variables.projetoId ? { ...projeto, ...result.projeto } : projeto
                )));
            }
            invalidate(queryClient, [nextOsKeys.clientes(), nextOsKeys.ciclos(), ...(variables.projetoId ? [nextOsKeys.projetos()] : [])]);
            if (!variables?.silentError && !result?.alreadyExisted) toast.success(result?.message || "Estrutura do Drive criada.");
        },
        // Verificações automáticas e passivas não devem criar notificações em loop.
        // Tentativas solicitadas pelo usuário continuam exibindo o erro completo.
        onError: (error, variables) => {
            if (!variables?.silentError) toast.error(getErrorMessage(error));
        },
    });
}
function getCommonState(queries) {
    return {
        isLoading: queries.some((query) => query.isLoading),
        isFetching: queries.some((query) => query.isFetching),
        error: queries.find((query) => query.error)?.error ?? null,
        refetchAll: async () => Promise.all(queries.map((query) => query.refetch())),
    };
}
export function useContratosPageData() {
    const { canPerform } = useAuth();
    // A primeira leitura deve ser de Contrato. Dados auxiliares nao podem
    // disputar o lote inicial nem bloquear contratos confirmados na tela.
    const contratosQuery = useContratos(true, true);
    const contractsConfirmed = Array.isArray(contratosQuery.data);
    const clientesQuery = useClientes(contractsConfirmed && canPerform("read", "Cliente"));
    const catalogoQuery = useCatalogo(contractsConfirmed && canPerform("read", "Catalogo"));
    const ciclosQuery = useCiclosMensais(contractsConfirmed && canPerform("read", "CicloMensal"));
    const projetosQuery = useProjetos(contractsConfirmed && canPerform("read", "Projeto"));
    const financeiroQuery = useFinanceiro(contractsConfirmed && canPerform("read", "Financeiro"));
    const recoveryAttemptRef = useRef(0);
    useEffect(() => {
        if (contractsConfirmed) { recoveryAttemptRef.current = 0; return undefined; }
        if (!contratosQuery.isError || contratosQuery.isFetching) return undefined;
        const operationalError = /** @type {Error & {status?:number,response?:{status?:number}}} */ (contratosQuery.error);
        const status = Number(operationalError?.status ?? operationalError?.response?.status ?? 0);
        if (!(status === 0 || status === 408 || status === 429 || status >= 500)) return undefined;
        const delay = Math.min(5_000 * (2 ** Math.min(recoveryAttemptRef.current++, 3)), 40_000);
        const timer = setTimeout(() => {
            if (document.visibilityState !== "hidden" && navigator.onLine !== false) void contratosQuery.refetch();
        }, delay);
        return () => clearTimeout(timer);
    }, [contractsConfirmed, contratosQuery.isError, contratosQuery.isFetching, contratosQuery.error]);
    useEffect(() => {
        const recover = () => {
            if (document.visibilityState !== "hidden" && navigator.onLine !== false
                && !contractsConfirmed && contratosQuery.isError && !contratosQuery.isFetching) void contratosQuery.refetch();
        };
        document.addEventListener("visibilitychange", recover);
        window.addEventListener("online", recover);
        return () => { document.removeEventListener("visibilitychange", recover); window.removeEventListener("online", recover); };
    }, [contractsConfirmed, contratosQuery.isError, contratosQuery.isFetching, contratosQuery.refetch]);
    const contratos = contratosQuery.data ?? [];
    const clientes = clientesQuery.data ?? [];
    const catalogo = (catalogoQuery.data ?? []).filter((item) => item.tipo_item !== "produto");
    const ciclos = ciclosQuery.data ?? [];
    const projetos = projetosQuery.data ?? [];
    const financeiro = financeiroQuery.data ?? [];
    const currentMonthRef = useMemo(() => getCurrentMonthRef(), []);
    const clientesById = useMemo(() => new Map(clientes.map((cliente) => [cliente.id, cliente])), [clientes]);
    const catalogoById = useMemo(() => new Map(catalogo.map((produto) => [produto.id, produto])), [catalogo]);
    const stats = useMemo(() => {
        const operacionais = contratos.filter((item) => item.arquivado !== true);
        const ativos = operacionais.filter((item) => item.status_contrato === "ativo");
        const totalMensal = ativos.reduce((acc, contrato) => acc + Number(contrato.valor_mensal ?? 0), 0);
        const financeiroAberto = financeiro.filter((item) => !["pago", "cancelado"].includes(item.status_pagamento));
        return {
            ativos: ativos.length,
            propostas: operacionais.filter((item) => item.status_contrato === "proposta").length,
            ticket: ativos.length > 0 ? totalMensal / ativos.length : 0,
            aVencer: financeiroAberto.filter((item) => Number(item.dias_para_vencer ?? 999) >= 0 && Number(item.dias_para_vencer ?? 999) <= 7).length,
            inadimplentes: financeiroAberto.filter((item) => ["atrasado", "inadimplente"].includes(item.saude_financeira) || item.status_pagamento === "atrasado").length,
        };
    }, [contratos, financeiro]);
    const getClienteById = useCallback((id) => (id ? clientesById.get(id) ?? null : null), [clientesById]);
    const getProdutoById = useCallback((id) => (id ? catalogoById.get(id) ?? null : null), [catalogoById]);
    const getCurrentCycleByContractId = useCallback((contractId) => ciclos.find((item) => item.contrato_id === contractId && item.mes_referencia === currentMonthRef) ?? null, [ciclos, currentMonthRef]);
    const getProjectByContractId = useCallback((contractId) => projetos.find((item) => item.contrato_id === contractId && item.arquivado !== true) ?? null, [projetos]);
    const getFinanceiroByContratoId = useCallback((contractId) => {
        const related = financeiro.filter((item) => item.contrato_id === contractId);
        const open = related.filter((item) => !["pago", "cancelado"].includes(item.status_pagamento));
        if (open.length === 0) return null;
        return open.slice().sort((a, b) => {
            const aDays = Number(a.dias_para_vencer ?? 999999);
            const bDays = Number(b.dias_para_vencer ?? 999999);
            const aOverdue = aDays < 0 ? 0 : 1;
            const bOverdue = bDays < 0 ? 0 : 1;
            if (aOverdue !== bOverdue) return aOverdue - bOverdue;
            return aDays - bDays;
        })[0] ?? null;
    }, [financeiro]);
    return {
        contratos,
        clientes,
        catalogo,
        ciclos,
        projetos,
        financeiro,
        stats,
        currentMonthRef,
        // Somente falha na lista principal deve bloquear o modulo de contratos.
        isLoading: !contractsConfirmed && (contratosQuery.isLoading || contratosQuery.isFetching),
        isFetching: contratosQuery.isFetching || [clientesQuery, catalogoQuery, ciclosQuery, projetosQuery, financeiroQuery].some((query) => query.isFetching),
        error: !contractsConfirmed ? contratosQuery.error : null,
        hasConfirmedContracts: contractsConfirmed,
        financialSummaryAvailable: Array.isArray(financeiroQuery.data),
        cycleDataAvailable: Array.isArray(ciclosQuery.data),
        projectDataAvailable: Array.isArray(projetosQuery.data),
        clientDataAvailable: Array.isArray(clientesQuery.data),
        catalogDataAvailable: Array.isArray(catalogoQuery.data),
        auxiliaryReadFailures: [
            { name: "Clientes", query: clientesQuery }, { name: "Catálogo", query: catalogoQuery }, { name: "Ciclos", query: ciclosQuery },
            { name: "Projetos", query: projetosQuery }, { name: "Financeiro", query: financeiroQuery },
        ].filter(({ query }) => query.isError && query.data === undefined).map(({ name }) => name),
        refetchAll: async () => {
            const primary = await contratosQuery.refetch();
            if (primary.isError) return primary;
            const extras = [
                { resource: "Cliente", query: clientesQuery }, { resource: "Catalogo", query: catalogoQuery }, { resource: "CicloMensal", query: ciclosQuery },
                { resource: "Projeto", query: projetosQuery }, { resource: "Financeiro", query: financeiroQuery },
            ].filter(({ resource }) => canPerform("read", resource));
            await Promise.allSettled(extras.map(({ query }) => query.refetch()));
            return primary;
        },
        getClienteById,
        getProdutoById,
        getCurrentCycleByContractId,
        getProjectByContractId,
        getFinanceiroByContratoId,
    };
}
export function usePecasPageData() {
    const pecasQuery = usePecas();
    const ciclosQuery = useCiclosMensais();
    const contratosQuery = useContratos();
    const projetosQuery = useProjetos();
    const clientesQuery = useClientes();
    const tarefasQuery = useTarefas();
    // A página não usa dados de ConversaIA. Não exigir essa permissão para
    // mostrar entregáveis, nem incluir o recurso na leitura agrupada.
    const pecas = pecasQuery.data ?? [];
    const ciclos = ciclosQuery.data ?? [];
    const contratos = contratosQuery.data ?? [];
    const projetos = projetosQuery.data ?? [];
    const clientes = clientesQuery.data ?? [];
    const tarefas = tarefasQuery.data ?? [];
    const clientesById = useMemo(() => new Map(clientes.map((cliente) => [cliente.id, cliente])), [clientes]);
    const ciclosById = useMemo(() => new Map(ciclos.map((ciclo) => [ciclo.id, ciclo])), [ciclos]);
    const contratosById = useMemo(() => new Map(contratos.map((contrato) => [contrato.id, contrato])), [contratos]);
    const projetosById = useMemo(() => new Map(projetos.map((projeto) => [projeto.id, projeto])), [projetos]);
    const pageLoadingState = getDeliverablesLoadingState(pecasQuery, {
        Clientes: clientesQuery,
        Ciclos: ciclosQuery,
        Contratos: contratosQuery,
        Projetos: projetosQuery,
        Tarefas: tarefasQuery,
    });
    const stats = useMemo(() => {
        return {
            total: pecas.length,
            // peças marcadas como publicadas ou com status "publicado"
            publicadas: pecas.filter((item) => item.status_da_peca === "publicado").length,
            // peças em fase de aprovação
            aprovacao: pecas.filter((item) => item.status_da_peca === "aguardando_aprovacao").length,
            producao: pecas.filter((item) => item.status_da_peca === "producao").length,
        };
    }, [pecas]);
    return {
        pecas,
        ciclos,
        contratos,
        projetos,
        clientes,
        tarefas,
        stats,
        ...pageLoadingState,
        refetchAll: async () => Promise.all([
            pecasQuery.refetch(), ciclosQuery.refetch(), contratosQuery.refetch(), projetosQuery.refetch(),
            clientesQuery.refetch(), tarefasQuery.refetch(),
        ]),
        getClienteById: (id) => (id ? clientesById.get(id) ?? null : null),
        getCicloById: (id) => (id ? ciclosById.get(id) ?? null : null),
        getContratoById: (id) => (id ? contratosById.get(id) ?? null : null),
        getProjetoById: (id) => (id ? projetosById.get(id) ?? null : null),
    };
}
export function useCatalogoPageData() {
    const catalogoQuery = useCatalogo();
    const contratosQuery = useContratos();
    const items = catalogoQuery.data ?? [];
    const contratos = contratosQuery.data ?? [];
    const stats = useMemo(() => {
        return {
            total: items.length,
            visiveis: items.filter((item) => item.visivel_no_site).length,
            ativos: items.filter((item) => item.status === "ativo").length,
            emUso: new Set(contratos.map((contrato) => contrato.produto_catalogo_id).filter(Boolean)).size,
        };
    }, [items, contratos]);
    return {
        items,
        contratos,
        stats,
        ...getCommonState([catalogoQuery, contratosQuery]),
    };
}
export function useClientesPageData() {
    const { canAccessModule, canPerform } = useAuth();
    // A warm snapshot is useful for reading, but a reopened native editor should revalidate its version.
    const clientesQuery = useClientes(true, appParams.nativeSession === true && canPerform("update", "Cliente"));
    const contratosQuery = useContratos(canAccessModule("contratos"));
    const clientes = clientesQuery.data ?? [];
    const contratos = contratosQuery.data ?? [];
    const stats = useMemo(() => ({
        total: clientes.length,
        leads: clientes.filter((item) => item.status === "lead").length,
        ativos: clientes.filter((item) => item.status === "ativo").length,
        pausados: clientes.filter((item) => item.status === "pausado").length,
        encerrados: clientes.filter((item) => item.status === "encerrado").length,
        comContratos: new Set(contratos.map((item) => item.cliente_id).filter(Boolean)).size,
    }), [clientes, contratos]);
    const contractCountByClientId = useMemo(() => {
        const map = new Map();
        contratos.forEach((contrato) => {
            if (!contrato.cliente_id)
                return;
            map.set(contrato.cliente_id, (map.get(contrato.cliente_id) ?? 0) + 1);
        });
        return map;
    }, [contratos]);
    return {
        clientes,
        contratos,
        stats,
        ...getCommonState([clientesQuery, contratosQuery]),
        getContractCount: (clientId) => contractCountByClientId.get(clientId) ?? 0,
    };
}
export function useDashboardPageData(month = "") {
    const clientesQuery = useClientes();
    const ciclosQuery = useCiclosMensais();
    const projetosQuery = useProjetos();
    const tarefasQuery = useTarefas();
    const pecasQuery = usePecas();
    const agendaQuery = useAgenda();
    const timeMonth = /^\d{4}-\d{2}$/.test(String(month || "")) ? month : "";
    const timeEntriesQuery = useTimeEntries(timeMonth, true);
    const responsibleDirectoryQuery = useResponsibleDirectory("Tarefa");
    const clientes = clientesQuery.data ?? [];
    const ciclos = ciclosQuery.data ?? [];
    const projetos = projetosQuery.data ?? [];
    const tarefas = tarefasQuery.data ?? [];
    const pecas = pecasQuery.data ?? [];
    const agenda = agendaQuery.data ?? [];
    const timeEntries = timeEntriesQuery.data?.records ?? [];
    const timeScope = timeEntriesQuery.data?.scope ?? { limit: 1000, potentiallyTruncated: false };
    const responsibleDirectory = responsibleDirectoryQuery.data ?? [];
    const coreQueries = [clientesQuery, ciclosQuery, projetosQuery, tarefasQuery, pecasQuery, agendaQuery, responsibleDirectoryQuery];
    const queries = [...coreQueries, timeEntriesQuery];
    const clientesById = useMemo(() => new Map(clientes.map((cliente) => [cliente.id, cliente])), [clientes]);
    const ciclosById = useMemo(() => new Map(ciclos.map((ciclo) => [ciclo.id, ciclo])), [ciclos]);
    const pecasById = useMemo(() => new Map(pecas.map((peca) => [peca.id, peca])), [pecas]);
    const scope = useMemo(() => getDashboardDataScope({ clientes, ciclos, tarefas, pecas, agenda }), [clientes, ciclos, tarefas, pecas, agenda]);
    const coreErrors = coreQueries.map((query) => query.error).filter(Boolean);
    const timeError = timeEntriesQuery.error || null;
    const hasLoadedData = coreQueries.some((query) => query.data !== undefined);
    return {
        clientes,
        ciclos,
        projetos,
        tarefas,
        pecas,
        agenda,
        timeEntries,
        timeScope,
        timeError,
        responsibleDirectory,
        scope,
        isLoading: !hasLoadedData && coreQueries.some((query) => query.isPending),
        isFetching: queries.some((query) => query.isFetching),
        error: !hasLoadedData && coreErrors.length ? coreErrors[0] : null,
        partialError: hasLoadedData && (coreErrors.length > 0 || Boolean(timeError)),
        partialLoading: hasLoadedData && queries.some((query) => query.isPending),
        refetchAll: async () => Promise.all(queries.map((query) => query.refetch())),
        getClienteById: (id) => (id ? clientesById.get(id) ?? null : null),
        getCycleById: (id) => (id ? ciclosById.get(id) ?? null : null),
        getPieceById: (id) => (id ? pecasById.get(id) ?? null : null),
    };
}