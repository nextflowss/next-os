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
  "responsavel_id",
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

export function verifyPersistedContractFields(saved, payload) {
  const rejectedFields = PERSISTENCE_FIELDS.filter((field) => (
    payload?.[field] !== undefined && comparable(saved?.[field]) !== comparable(payload[field])
  ));
  if (rejectedFields.length) {
    throw new Error(`A Base44 não confirmou todos os dados do contrato. Campos não persistidos: ${rejectedFields.join(", ")}.`);
  }
  return saved;
}

export const contratoService = {
  getById(id) { return executeContratoWrite("get", () => authorizedDataService.getRecord("Contrato", id)); },
  create(payload) {
    return executeContratoWrite("create", async () => verifyPersistedContractFields(
      await authorizedDataService.command("Contrato", "create", { data: payload }),
      payload,
    ));
  },

  update(id, payload) {
    return executeContratoWrite("update", async () => verifyPersistedContractFields(
      await authorizedDataService.command("Contrato", payload?.arquivado === true ? "archive" : payload?.arquivado === false ? "restore" : "update", { id, data: payload, reason: payload?.motivo_arquivamento }),
      payload,
    ));
  },

  hardDelete(id) {
    return executeContratoWrite("delete", () => authorizedDataService.command("Contrato", "delete", { id }));
  },
};
