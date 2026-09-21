import { base44 } from "@/api/base44Client";

function payload(response) {
  return response?.data ?? response;
}

async function invoke(operation, data) {
  const result = payload(await base44.functions.invoke("projectCascade", { operation, ...data }));
  if (result?.error) {
    const error = new Error(result.error);
    error.code = result.code;
    throw error;
  }
  return result;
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
