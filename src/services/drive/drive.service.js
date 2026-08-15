import { base44 } from "@/api/base44Client";

/** @typedef {{ clienteId?: string, cicloId?: string, mesReferencia?: string }} DriveStructureVariables */
/** @typedef {{ blob?: Blob, clienteId?: string, cicloId?: string, conversaId?: string, pecaId?: string, fileName?: string, fileRole?: "cliente" | "producao" }} SaveRoteiroPdfVariables */

function functionResult(response, fallbackMessage) {
  const data = response?.data ?? response;
  if (data?.error) {
    const error = Object.assign(new Error(data.error || fallbackMessage), { code: data.code });
    throw error;
  }
  return data;
}

async function invokeDriveFunction(functionName, payload, fallbackMessage) {
  try {
    return functionResult(await base44.functions.invoke(functionName, payload), fallbackMessage);
  } catch (caught) {
    const data = caught?.response?.data;
    if (data?.error) {
      throw Object.assign(new Error(data.error), {
        code: data.code,
        status: caught.response?.status,
      });
    }
    if (caught instanceof Error) throw caught;
    throw new Error(fallbackMessage);
  }
}

export const driveService = {
  async ensureClientStructure(/** @type {DriveStructureVariables} */ options = {}) {
    const { clienteId, cicloId, mesReferencia } = options;
    return invokeDriveFunction("createClientDriveFolder", {
      clienteId,
      ...(cicloId ? { cicloId } : {}),
      ...(mesReferencia ? { mesReferencia } : {}),
    }, "Não foi possível sincronizar a estrutura do Drive.");
  },

  async saveRoteiroPdf(/** @type {SaveRoteiroPdfVariables} */ options = {}) {
    const { blob, clienteId, cicloId, conversaId, pecaId, fileName, fileRole } = options;
    if (!(blob instanceof Blob)) throw new Error("O PDF ainda não está disponível.");
    const safeName = fileName || "roteiro.pdf";
    const pdf = blob instanceof File
      ? blob
      : new File([blob], safeName, { type: "application/pdf" });
    return invokeDriveFunction("saveRoteiroPdfToDrive", {
      pdf,
      clienteId,
      cicloId,
      conversaId,
      ...(pecaId ? { pecaId } : {}),
      ...(fileName ? { fileName } : {}),
      ...(fileRole ? { fileRole } : {}),
    }, "Não foi possível salvar o PDF no Drive.");
  },
};
