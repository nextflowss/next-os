import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

function payload(response) {
  return response?.data ?? response;
}

async function invoke(operation, data) {
  try {
    const result = payload(await invokeNextOSBackendFunction("projectCascade", { operation, ...data }));
    if (result?.error) throw Object.assign(new Error(result.error), { code: result.code });
    return result;
  } catch (caught) {
    const body = caught?.response?.data || caught?.data || {};
    throw Object.assign(new Error(body.error || caught?.message || "Não foi possível concluir a operação do projeto."), {
      code: body.code || caught?.code || "PROJECT_CASCADE_FAILED",
    });
  }
}

export const projectCascadeService = {
  preview(projectId) {
    return invoke("preview", { projectId });
  },
  archive(projectId, reason = "") {
    return invoke("archive", { projectId, reason });
  },
  restore(projectId) {
    return invoke("restore", { projectId });
  },
  purge(projectId, confirmation) {
    return invoke("purge", { projectId, confirmation });
  },
};
