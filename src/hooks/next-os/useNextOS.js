import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { arquivarProdutoOferta, atualizarProdutoOferta, criarProdutoOferta, restaurarProdutoOferta } from "@/commands/catalogo/catalogo.commands";
import { arquivarCliente, atualizarCliente, criarCliente } from "@/commands/clientes/cliente.commands";
import { arquivarContrato, atualizarContrato, criarContrato } from "@/commands/contratos/contrato.commands";
import { alterarPublicacaoPeca, arquivarPeca, atualizarPeca, criarPeca } from "@/commands/producao/peca.commands";
import { gerarTarefasDaPeca } from "@/commands/producao/tarefa.commands";
import { normalizePecaStatusRecord } from "@/features/os/pecas/peca.schema";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { createCycleFlowFromContract, getCurrentMonthRef, getLastDayOfMonth, getNextContractCode, humanMonthRef, seedCatalogDefaults, syncClientStatusById, } from "@/lib/nextos";
import { unwrapCommandResult } from "@/services/core/command-result";
import { driveService } from "@/services/drive/drive.service";
import { productionStateService } from "@/services/producao/production-state.service";
const entities = base44.entities;

/** @typedef {Record<string, unknown>} EntityPayload */
/** @typedef {{ id?: string, data: EntityPayload }} SaveMutationVariables */
/** @typedef {{ id?: string, data: EntityPayload & { codigo_contrato?: string } }} SaveContratoMutationVariables */
/** @typedef {{ id: string, clientId?: string }} DeleteContratoMutationVariables */
/** @typedef {{ contractId: string, monthRef?: string, dueDate?: string, overwriteTasks?: boolean }} OpenContractCycleMutationVariables */
/** @typedef {{ id: string, publicado?: boolean, status_da_peca?: string }} TogglePublishedPecaMutationVariables */
/** @typedef {{ id: string, visivel_no_site?: boolean }} ToggleCatalogoVisibilityMutationVariables */

function getErrorMessage(error) {
    if (error instanceof Error)
        return error.message;
    return "Ocorreu um erro inesperado.";
}
async function invalidate(queryClient, keys) {
    await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
export function useClientes() {
    return useQuery({ queryKey: nextOsKeys.clientes(), queryFn: async () => (await entities.Cliente.list("-created_date", 500)).filter((item) => item.arquivado !== true) });
}
export function useContratos() {
    return useQuery({ queryKey: nextOsKeys.contratos(), queryFn: async () => (await entities.Contrato.list("-created_date", 500)).filter((item) => item.arquivado !== true) });
}
export function useCiclosMensais() {
    return useQuery({ queryKey: nextOsKeys.ciclos(), queryFn: async () => (await entities.CicloMensal.list("-created_date", 500)).filter((item) => item.arquivado !== true) });
}
export function usePecas() {
    return useQuery({
        queryKey: nextOsKeys.pecas(),
        queryFn: async () => {
            const pecas = await entities.PecaConteudo.list("ordem_da_peca", 500);
            return pecas.filter((item) => item.arquivado !== true).map(normalizePecaStatusRecord);
        },
    });
}
export function useTarefas() {
    return useQuery({ queryKey: nextOsKeys.tarefas(), queryFn: async () => (await entities.Tarefa.list("ordem", 500)).filter((item) => item.arquivado !== true) });
}
export function useConversasIA(tipo = "roteiro") {
    return useQuery({
        queryKey: nextOsKeys.conversas(tipo),
        queryFn: async () => (await entities.ConversaIA.filter({ tipo }, "-data_ultima_interacao", 500))
            .filter((item) => item.status !== "excluida"),
    });
}
export function useCatalogo() {
    return useQuery({ queryKey: nextOsKeys.catalogo(), queryFn: () => entities.Catalogo.list("-created_date", 500) });
}
export function useFinanceiro() {
    return useQuery({ queryKey: nextOsKeys.financeiro(), queryFn: async () => (await entities.Financeiro.list("-created_date", 500)).filter((item) => item.arquivado !== true) });
}
export function useTrabalhos() {
    return useQuery({
        queryKey: nextOsKeys.trabalhos(),
        queryFn: async () => (await entities.Trabalho.list("-created_date", 500)).filter((item) => item.arquivado !== true),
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
                const updated = unwrapCommandResult(await atualizarContrato(id, data));
                if (updated.cliente_id)
                    await syncClientStatusById(updated.cliente_id);
                return updated;
            }
            const codigo_contrato = data.codigo_contrato || (await getNextContractCode());
            const created = unwrapCommandResult(await criarContrato({ ...data, codigo_contrato }));
            if (created.cliente_id)
                await syncClientStatusById(created.cliente_id);
            return created;
        },
        onSuccess: async (_, variables) => {
            await invalidate(queryClient, [
                nextOsKeys.contratos(),
                nextOsKeys.ciclos(),
                nextOsKeys.tarefas(),
                nextOsKeys.financeiro(),
                nextOsKeys.clientes(),
            ]);
            toast.success(variables.id ? "Contrato atualizado com sucesso." : "Contrato criado com sucesso.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useDeleteContratoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {DeleteContratoMutationVariables} */
            { id, clientId }
        ) => {
            unwrapCommandResult(await arquivarContrato(id));
            if (clientId)
                await syncClientStatusById(clientId);
            return true;
        },
        onSuccess: async () => {
            await invalidate(queryClient, [
                nextOsKeys.contratos(),
                nextOsKeys.ciclos(),
                nextOsKeys.tarefas(),
                nextOsKeys.financeiro(),
                nextOsKeys.clientes(),
            ]);
            toast.success("Contrato excluído com sucesso.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useOpenContractCycleMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {OpenContractCycleMutationVariables} */
            { contractId, monthRef = getCurrentMonthRef(), dueDate, overwriteTasks = false, }
        ) => createCycleFlowFromContract({
            contractId,
            monthRef,
            dueDate: dueDate ?? getLastDayOfMonth(monthRef),
            overwriteTasks,
        }),
        onSuccess: async (result) => {
            await invalidate(queryClient, [
                nextOsKeys.contratos(),
                nextOsKeys.ciclos(),
                nextOsKeys.tarefas(),
                nextOsKeys.financeiro(),
                nextOsKeys.pecas(),
                nextOsKeys.clientes(),
            ]);
            toast.success("Fluxo do mês atualizado com sucesso.");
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
        onSuccess: async (saved, variables) => {
            await invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos(), nextOsKeys.clientes()]);
            toast.success(variables.id ? "Peça atualizada com sucesso." : "Peça criada com sucesso.");
            for (const warning of saved?.__commandWarnings || []) toast.warning(warning);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useDeletePecaMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {string} */ pecaId) => {
            const result = await arquivarPeca(pecaId);
            return { ...unwrapCommandResult(result), __commandWarnings: result.meta?.warnings || [] };
        },
        onSuccess: async (archived) => {
            await invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos(), nextOsKeys.clientes()]);
            toast.success("Peça excluída com sucesso.");
            for (const warning of archived?.__commandWarnings || []) toast.warning(warning);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useTogglePublishedPecaMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {TogglePublishedPecaMutationVariables} */ peca) => {
            // quando marcar como publicado: status_da_peca vira "publicado";
            // ao desmarcar, regride para o último status oficial antes da publicação
            const result = await alterarPublicacaoPeca(peca.id, peca.status_da_peca !== "publicado");
            return { ...unwrapCommandResult(result), __commandWarnings: result.meta?.warnings || [] };
        },
        onSuccess: async (updated) => {
            await invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos()]);
            toast.success("Status da peça atualizado.");
            for (const warning of updated?.__commandWarnings || []) toast.warning(warning);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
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
        onSuccess: async (_, variables) => {
            await invalidate(queryClient, [nextOsKeys.catalogo()]);
            toast.success(variables.id ? "Produto atualizado com sucesso." : "Produto criado com sucesso.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useSeedCatalogoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => seedCatalogDefaults(),
        onSuccess: async (result) => {
            await invalidate(queryClient, [nextOsKeys.catalogo()]);
            toast.success(`Catálogo sincronizado. ${result.created.length} criados e ${result.updated.length} atualizados.`);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useArchiveCatalogoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {{ id: string, motivo?: string }} */ archive) => unwrapCommandResult(await arquivarProdutoOferta(archive.id, archive.motivo)),
        onSuccess: async () => {
            await invalidate(queryClient, [nextOsKeys.catalogo()]);
            toast.success("Produto arquivado com sucesso.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useRestoreCatalogoMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {string} */ catalogoId) => unwrapCommandResult(await restaurarProdutoOferta(catalogoId)),
        onSuccess: async () => {
            await invalidate(queryClient, [nextOsKeys.catalogo()]);
            toast.success("Produto restaurado com sucesso.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useToggleCatalogoVisibilityMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {ToggleCatalogoVisibilityMutationVariables} */ item) => unwrapCommandResult(await atualizarProdutoOferta(item.id, { visivel_no_site: !item.visivel_no_site })),
        onSuccess: async () => {
            await invalidate(queryClient, [nextOsKeys.catalogo()]);
            toast.success("Visibilidade atualizada.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useSaveClienteMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            /** @type {SaveMutationVariables} */
            { id, data }
        ) => {
            const result = id
                ? await atualizarCliente(id, data)
                : await criarCliente(data);
            return unwrapCommandResult(result);
        },
        onSuccess: async (_, variables) => {
            await invalidate(queryClient, [nextOsKeys.clientes()]);
            toast.success(variables.id ? "Cliente atualizado com sucesso." : "Cliente criado com sucesso.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useDeleteClienteMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (/** @type {string} */ clienteId) => unwrapCommandResult(await arquivarCliente(clienteId)),
        onSuccess: async () => {
            await invalidate(queryClient, [nextOsKeys.clientes(), nextOsKeys.contratos(), nextOsKeys.ciclos()]);
            toast.success("Cliente excluído com sucesso.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useGeneratePieceTasksMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: gerarTarefasDaPeca,
        onSuccess: async (result) => {
            await invalidate(queryClient, [nextOsKeys.tarefas(), nextOsKeys.ciclos()]);
            const createdCount = result?.created?.length || 0;
            toast.success(createdCount > 0 ? `${createdCount} tarefa(s) criada(s).` : "As tarefas da peça já estavam completas.");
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
            await invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos(), nextOsKeys.tarefas()]);
            toast.success("Status da peça recalculado.");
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
            await invalidate(queryClient, [nextOsKeys.pecas(), nextOsKeys.ciclos(), nextOsKeys.tarefas()]);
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
            await invalidate(queryClient, [nextOsKeys.ciclos(), nextOsKeys.pecas(), nextOsKeys.tarefas()]);
            toast.success("Status do ciclo recalculado.");
            for (const warning of result?.warnings || []) toast.warning(warning);
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
export function useEnsureDriveStructureMutation() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (/** @type {{ clienteId?: string, cicloId?: string, mesReferencia?: string }} */ variables) => driveService.ensureClientStructure(variables),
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
            await invalidate(queryClient, [nextOsKeys.clientes(), nextOsKeys.ciclos()]);
            toast.success(result?.alreadyExisted ? "Estrutura do Drive atualizada." : "Estrutura do Drive criada.");
        },
        onError: (error) => toast.error(getErrorMessage(error)),
    });
}
function getCommonState(queries) {
    return {
        isLoading: queries.some((query) => query.isPending),
        isFetching: queries.some((query) => query.isFetching),
        error: queries.find((query) => query.error)?.error ?? null,
        refetchAll: async () => Promise.all(queries.map((query) => query.refetch())),
    };
}
export function useContratosPageData() {
    const contratosQuery = useContratos();
    const clientesQuery = useClientes();
    const catalogoQuery = useCatalogo();
    const ciclosQuery = useCiclosMensais();
    const financeiroQuery = useFinanceiro();
    const contratos = contratosQuery.data ?? [];
    const clientes = clientesQuery.data ?? [];
    const catalogo = catalogoQuery.data ?? [];
    const ciclos = ciclosQuery.data ?? [];
    const financeiro = financeiroQuery.data ?? [];
    const currentMonthRef = useMemo(() => getCurrentMonthRef(), []);
    const clientesById = useMemo(() => new Map(clientes.map((cliente) => [cliente.id, cliente])), [clientes]);
    const catalogoById = useMemo(() => new Map(catalogo.map((produto) => [produto.id, produto])), [catalogo]);
    const stats = useMemo(() => {
        const totalMensal = contratos.reduce((acc, contrato) => acc + Number(contrato.valor_mensal ?? 0), 0);
        return {
            ativos: contratos.filter((item) => item.status_contrato === "ativo").length,
            propostas: contratos.filter((item) => item.status_contrato === "proposta").length,
            ticket: contratos.length > 0 ? totalMensal / contratos.length : 0,
            aVencer: financeiro.filter((item) => Number(item.dias_para_vencer ?? 999) >= 0 && Number(item.dias_para_vencer ?? 999) <= 7).length,
            inadimplentes: financeiro.filter((item) => item.saude_financeira === "inadimplente" || item.status_pagamento === "atrasado").length,
        };
    }, [contratos, financeiro]);
    const getClienteById = useCallback((id) => (id ? clientesById.get(id) ?? null : null), [clientesById]);
    const getProdutoById = useCallback((id) => (id ? catalogoById.get(id) ?? null : null), [catalogoById]);
    const getCurrentCycleByContractId = useCallback((contractId) => ciclos.find((item) => item.contrato_id === contractId && item.mes_referencia === currentMonthRef) ?? null, [ciclos, currentMonthRef]);
    const getFinanceiroByContratoId = useCallback((contractId) => financeiro.find((item) => item.contrato_id === contractId) ?? null, [financeiro]);
    return {
        contratos,
        clientes,
        catalogo,
        ciclos,
        financeiro,
        stats,
        currentMonthRef,
        ...getCommonState([contratosQuery, clientesQuery, catalogoQuery, ciclosQuery, financeiroQuery]),
        getClienteById,
        getProdutoById,
        getCurrentCycleByContractId,
        getFinanceiroByContratoId,
    };
}
export function usePecasPageData() {
    const pecasQuery = usePecas();
    const ciclosQuery = useCiclosMensais();
    const clientesQuery = useClientes();
    const conversasQuery = useConversasIA("roteiro");
    const pecas = pecasQuery.data ?? [];
    const ciclos = ciclosQuery.data ?? [];
    const clientes = clientesQuery.data ?? [];
    const conversas = conversasQuery.data ?? [];
    const clientesById = useMemo(() => new Map(clientes.map((cliente) => [cliente.id, cliente])), [clientes]);
    const ciclosById = useMemo(() => new Map(ciclos.map((ciclo) => [ciclo.id, ciclo])), [ciclos]);
    const conversasById = useMemo(() => new Map(conversas.map((conversa) => [conversa.id, conversa])), [conversas]);
    const conversasByPecaId = useMemo(() => {
        const map = new Map();
        conversas.forEach((conversa) => {
            if (conversa.peca_conteudo_id && !map.has(conversa.peca_conteudo_id)) map.set(conversa.peca_conteudo_id, conversa);
        });
        return map;
    }, [conversas]);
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
        clientes,
        conversas,
        stats,
        ...getCommonState([pecasQuery, ciclosQuery, clientesQuery, conversasQuery]),
        getClienteById: (id) => (id ? clientesById.get(id) ?? null : null),
        getCicloById: (id) => (id ? ciclosById.get(id) ?? null : null),
        getConversaById: (id) => (id ? conversasById.get(id) ?? null : null),
        getConversaByPecaId: (id) => (id ? conversasByPecaId.get(id) ?? null : null),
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
    const clientesQuery = useClientes();
    const contratosQuery = useContratos();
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
export function useDashboardPageData() {
    const clientesQuery = useClientes();
    const contratosQuery = useContratos();
    const ciclosQuery = useCiclosMensais();
    const tarefasQuery = useTarefas();
    const pecasQuery = usePecas();
    const financeiroQuery = useFinanceiro();
    const trabalhosQuery = useTrabalhos();
    const clientes = clientesQuery.data ?? [];
    const contratos = contratosQuery.data ?? [];
    const ciclos = ciclosQuery.data ?? [];
    const tarefas = tarefasQuery.data ?? [];
    const pecas = pecasQuery.data ?? [];
    const financeiro = financeiroQuery.data ?? [];
    const trabalhos = trabalhosQuery.data ?? [];
    const clientesById = useMemo(() => new Map(clientes.map((cliente) => [cliente.id, cliente])), [clientes]);
    const ciclosById = useMemo(() => new Map(ciclos.map((ciclo) => [ciclo.id, ciclo])), [ciclos]);
    const metrics = useMemo(() => {
        const leads = clientes.filter((item) => item.status === "lead").length;
        const clientesAtivos = clientes.filter((item) => item.status === "ativo").length;
        const contratosAtivos = contratos.filter((item) => item.status_contrato === "ativo").length;
        const ciclosRisco = ciclos.filter((item) => ["atencao", "critico"].includes(item.saude_do_ciclo || "")).length;
        const tarefasPendentes = tarefas.filter((item) => !["concluida", "cancelada"].includes(item.status)).length;
        const publicadas = pecas.filter((item) => item.status_da_peca === "publicado").length;
        const previsto = financeiro.reduce((acc, item) => acc + Number(item.total_previsto || 0), 0);
        return {
            leads,
            clientesAtivos,
            contratosAtivos,
            ciclosRisco,
            tarefasPendentes,
            publicadas,
            previsto,
            previstoFormatado: new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(previsto),
        };
    }, [clientes, contratos, ciclos, tarefas, pecas, financeiro]);
    const riskCycles = useMemo(() => ciclos.filter((item) => ["atencao", "critico"].includes(item.saude_do_ciclo || "")).slice(0, 5), [ciclos]);
    const openTasks = useMemo(() => tarefas.filter((item) => !["concluida", "cancelada"].includes(item.status)).slice(0, 6), [tarefas]);
    const latestPieces = useMemo(() => pecas.slice(0, 6), [pecas]);
    return {
        clientes,
        contratos,
        ciclos,
        tarefas,
        pecas,
        financeiro,
        trabalhos,
        metrics,
        riskCycles,
        openTasks,
        latestPieces,
        currentMonthRef: getCurrentMonthRef(),
        humanMonthRef,
        ...getCommonState([clientesQuery, contratosQuery, ciclosQuery, tarefasQuery, pecasQuery, financeiroQuery, trabalhosQuery]),
        getClienteById: (id) => (id ? clientesById.get(id) ?? null : null),
        getCycleById: (id) => (id ? ciclosById.get(id) ?? null : null),
    };
}
