import { atualizarContrato } from "@/commands/contratos/contrato.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { unwrapCommandResult } from "@/services/core/command-result";
import { driveService } from "@/services/drive/drive.service";
import { createFinancialScheduleForContract, createCycleFlowFromContract, syncClientStatusById } from "@/lib/nextos";

function assertClientReadyForContract(client) {
  const missing = [];
  const tipoPessoa = String(client?.tipo_pessoa || "pf");
  if (!String(client?.nome || "").trim()) missing.push("nome");
  if (tipoPessoa === "pf" && !String(client?.cpf || "").trim()) missing.push("CPF");
  if (tipoPessoa === "pj") {
    if (!String(client?.razao_social || "").trim()) missing.push("razão social");
    if (!String(client?.nome_fantasia || "").trim()) missing.push("nome fantasia");
    if (!String(client?.cnpj || "").trim()) missing.push("CNPJ");
  }
  for (const [field, label] of [["cep", "CEP"], ["rua", "rua"], ["numero", "número"], ["cidade", "cidade"], ["estado", "estado"]]) {
    if (!String(client?.[field] || "").trim()) missing.push(label);
  }
  if (!String(client?.telefone_whatsapp || "").trim() && !String(client?.email || "").trim()) {
    missing.push("telefone/WhatsApp ou e-mail");
  }
  if (missing.length) {
    throw new Error(`Complete a ficha do cliente antes de ativar o contrato: ${missing.join(", ")}.`);
  }
}

function isRecurringProduct(product, contract) {
  if (product) {
    return product.categoria_produto === "recorrente"
      || ["recorrencia", "assinatura"].includes(String(product.tipo_contrato || ""));
  }
  return String(contract?.tipo_valor || "") === "mensal";
}

function addDays(dateIso, days) {
  const base = String(dateIso || "").slice(0, 10);
  if (!base) return "";
  const date = new Date(base + "T12:00:00");
  if (Number.isNaN(date.getTime())) return "";
  date.setDate(date.getDate() + Math.max(1, Number(days || 0)));
  return date.toISOString().slice(0, 10);
}

function projectDeadline(contract, product) {
  return String(contract?.data_fim || "").slice(0, 10)
    || addDays(contract?.data_inicio || new Date().toISOString().slice(0, 10), product?.prazo_padrao_dias || 30);
}

async function ensureProjectFromContract({ contract, client, product, responsavelId }) {
  const existing = await authorizedDataService.listRelatedRecords("Projeto", "contrato_id", contract.id, "-created_date");
  const active = existing.filter(item => item.arquivado !== true);
  if (active.length > 1) throw new Error("Há projetos duplicados vinculados ao contrato. Concilie antes de ativar.");
  const current = active[0];
  if (current && (current.cliente_id !== contract.cliente_id || current.status === "cancelado")) throw new Error("O projeto existente possui vínculo divergente ou está cancelado.");
  if (current) return { project: current, existed: true };
  if (existing.length) throw new Error("Existe projeto arquivado. Restaure-o antes de ativar novamente.");

  const payload = {
    nome_projeto: product?.nome_produto
      ? `${product.nome_produto} - ${client?.nome || contract.nome_contrato}`
      : contract.nome_contrato,
    cliente_id: contract.cliente_id,
    produto_catalogo_id: contract.produto_catalogo_id || "",
    contrato_id: contract.id,
    tipo_projeto: product?.categoria_produto === "projeto" || product?.tipo_contrato === "projeto" ? "projeto" : "servico_avulso",
    status: "planejamento",
    data_inicio: String(contract.data_inicio || new Date().toISOString().slice(0, 10)).slice(0, 10),
    prazo: projectDeadline(contract, product),
    responsavel_id: responsavelId,
    briefing: "",
    observacoes: contract.observacoes || "",
    valor_venda: Number(contract.valor_mensal || 0),
    custo_interno: Number(contract.custo_interno || product?.custo_interno || 0),
  };

  const project = await authorizedDataService.command("Projeto", "create", { data: payload });
  if (!project?.id) throw new Error("O servidor não confirmou a criação do projeto.");
  return { project, existed: false };
}

/** @param {{contractId:string, monthRef?:string, dueDate?:string, responsavelId?:string, responsaveisIds?:string[]}} options */
export async function activateContractFlow({
  contractId,
  monthRef = "",
  dueDate,
  responsavelId = "",
  responsaveisIds = [],
}) {
  if (!contractId) throw new Error("Contrato não informado.");

  const contract = await authorizedDataService.getRecord("Contrato", contractId);
  if (!contract) throw new Error("Contrato não encontrado.");
  if (contract.arquivado === true || !["proposta","ativo"].includes(contract.status_contrato)) {
    throw new Error("Este contrato não está disponível para ativação.");
  }

  const [client, product] = await Promise.all([
    authorizedDataService.getRecord("Cliente", contract.cliente_id),
    contract.produto_catalogo_id
      ? authorizedDataService.getRecord("Catalogo", contract.produto_catalogo_id)
      : Promise.resolve(null),
  ]);

  if (!client) throw new Error("Cliente do contrato não encontrado.");
  if (client.status !== "ativo") {
    throw new Error("Ative o cliente no CRM e complete os dados de contratação antes de ativar o contrato.");
  }
  assertClientReadyForContract(client);
  if (!product) throw new Error("Vincule um produto/serviço do Catálogo antes de ativar o contrato.");

  const responsibleIds = [...new Set((responsaveisIds || []).filter(Boolean).map(String))];
  const owner = String(responsavelId || responsibleIds[0] || contract.responsavel_id || "").trim();
  if (!owner) throw new Error("Selecione o responsável operacional para ativar o contrato.");
  if (!responsibleIds.length) responsibleIds.push(owner);

  const recurring = isRecurringProduct(product, contract);
  if ((recurring && contract.tipo_valor === "total") || (!recurring && contract.tipo_valor === "mensal")) throw new Error("A natureza do valor não corresponde ao tipo de serviço do Catálogo. Corrija o contrato antes de ativar.");
  if (product.arquivado === true || client.arquivado === true) throw new Error("Cliente ou serviço arquivado.");
  const financial = await createFinancialScheduleForContract({ contract, client, product, requireAutomatic: true });
  if (!financial.automatic) {
    throw new Error(financial.reason || "A condição financeira do contrato precisa ser corrigida antes da ativação.");
  }

  let operational = null;
  let driveWarning = null;

  if (recurring) {
    operational = await createCycleFlowFromContract({
      contractId: contract.id,
      monthRef,
      dueDate,
      responsavelId: owner,
      responsaveisIds: responsibleIds,
      prepareDrive: true,
      activationHandoff: true,
    });
    if (!operational?.cycle?.id) throw new Error("O servidor não confirmou a abertura do ciclo.");
    driveWarning = operational?.driveWarning || null;
  } else {
    const projectResult = await ensureProjectFromContract({ contract, client, product, responsavelId: owner });
    let driveResult = null;
    try {
      driveResult = await driveService.ensureClientStructure({
        clienteId: client.id,
        projetoId: projectResult.project.id,
      });
    } catch (error) {
      driveWarning = {
        code: error?.code || "DRIVE_STRUCTURE_FAILED",
        message: error?.message || "O projeto foi criado, mas o Drive ainda não ficou pronto.",
      };
    }
    operational = { ...projectResult, driveResult };
  }

  let activeContract = contract;
  if (contract.status_contrato !== "ativo") {
    activeContract = unwrapCommandResult(await atualizarContrato(contract.id, { status_contrato: "ativo" }));
  }
  let clientSyncWarning = null;
  try { await syncClientStatusById(contract.cliente_id); }
  catch { clientSyncWarning = "Contrato ativado, mas não foi possível confirmar a atualização do CRM. Atualize a ficha do cliente."; }

  return {
    contract: activeContract,
    client,
    product,
    recurring,
    kind: recurring ? "ciclo" : "projeto",
    operational,
    financial,
    driveWarning,
    clientSyncWarning,
  };
}
