import { createBase44ServiceError } from "@/services/core/service-error";
import { authorizedDataService } from "@/services/access/access.service";

async function executeContratoWrite(operation, write) {
  try {
    return await write();
  } catch (error) {
    throw createBase44ServiceError(error, {
      entity: "Contrato",
      operation,
    });
  }
}

const PERSISTENCE_FIELDS = [
  "nome_contrato",
  "proposta_conversa_id",
  "tipo_valor",
  "forma_pagamento",
  "condicoes_pagamento",
  "numero_parcelas",
  "regra_renovacao",
  "autorizacao_uso_portfolio",
  "regra_propriedade_intelectual",
];

function comparable(value) {
  return String(value ?? "").trim();
}

function normalizeContractName(value) {
  return String(value ?? "")
    .trim()
    .replace(/^contrato\s+de\s+/i, "")
    .replace(/^contrato\s+/i, "")
    .trim();
}

function normalizeContractPayload(payload = {}) {
  if (payload?.nome_contrato === undefined) return payload;
  return { ...payload, nome_contrato: normalizeContractName(payload.nome_contrato) };
}

export function verifyPersistedContractFields(saved, payload) {
  const rejectedFields = PERSISTENCE_FIELDS.filter((field) => (
    payload?.[field] !== undefined && comparable(saved?.[field]) !== comparable(payload[field])
  ));
  if (payload?.proposta_conversa_id && !String(saved?.codigo_proposta_origem || "").trim()) rejectedFields.push("codigo_proposta_origem");
  if (rejectedFields.length) {
    throw new Error(`A Base44 não confirmou todos os dados do contrato. Campos não persistidos: ${rejectedFields.join(", ")}.`);
  }
  return saved;
}

export const contratoService = {
  getById(id) { return executeContratoWrite("get", () => authorizedDataService.getRecord("Contrato", id)); },
  create(payload) {
    const normalizedPayload = normalizeContractPayload(payload);
    return executeContratoWrite("create", async () => verifyPersistedContractFields(
      await authorizedDataService.command("Contrato", "create", { data: normalizedPayload }),
      normalizedPayload,
    ));
  },

  update(id, payload) {
    const normalizedPayload = normalizeContractPayload(payload);
    return executeContratoWrite("update", async () => verifyPersistedContractFields(
      await authorizedDataService.command("Contrato", normalizedPayload?.arquivado === true ? "archive" : normalizedPayload?.arquivado === false ? "restore" : "update", { id, data: normalizedPayload, reason: normalizedPayload?.motivo_arquivamento }),
      normalizedPayload,
    ));
  },

  hardDelete(id) {
    return executeContratoWrite("delete", () => authorizedDataService.command("Contrato", "delete", { id }));
  },
};
