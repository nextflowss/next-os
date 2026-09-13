import { base44 } from "@/api/base44Client";
import { appParams } from "@/lib/app-params";

/** @typedef {{ clienteId?: string, cicloId?: string, projetoId?: string, mesReferencia?: string }} DriveStructureVariables */
/** @typedef {{ blob?: Blob, clienteId?: string, cicloId?: string, conversaId?: string, pecaId?: string, generationId?: string, fileName?: string, fileRole?: "cliente" | "producao" }} SaveRoteiroPdfVariables */
/** @typedef {{ phase: "uploading" | "processing" | "done", percent: number, loaded?: number, total?: number }} DriveUploadProgress */
/** @typedef {{ file?: File, files?: File[], bundle?: boolean, clienteId?: string, cicloId?: string, pecaId?: string, tarefaId?: string, target?: "scripts" | "raw_video" | "raw_photos" | "projects" | "deliverables" | "deliverables_flyer" | "deliverables_video" | "assets", onProgress?: (progress: DriveUploadProgress) => void }} UploadDriveFileVariables */
/** @typedef {{ pecaId?: string }} ManageLinkedDriveFileVariables */

function functionResult(response, fallbackMessage) {
  const data = response?.data ?? response;
  if (data?.error) {
    const error = Object.assign(new Error(data.error || fallbackMessage), { code: data.code });
    throw error;
  }
  return data;
}

function currentAccessToken() {
  if (typeof window === "undefined") return appParams.token || "";
  return appParams.token
    || window.localStorage?.getItem("base44_access_token")
    || window.localStorage?.getItem("token")
    || "";
}

function uploadDriveFileWithProgress({ files, bundle = false, clienteId, cicloId, pecaId, tarefaId, target, onProgress }) {
  const selectedFiles = Array.isArray(files) ? files.filter((file) => file instanceof File && file.size > 0) : [];
  if (typeof XMLHttpRequest === "undefined") {
    if (selectedFiles.length !== 1) return Promise.reject(new Error("O envio múltiplo exige um navegador compatível."));
    return invokeDriveFunction("uploadDriveFile", {
      file: selectedFiles[0], clienteId, cicloId, target,
      ...(pecaId ? { pecaId } : {}),
      ...(tarefaId ? { tarefaId } : {}),
    }, "Não foi possível enviar o arquivo ao Drive.");
  }

  const token = currentAccessToken();
  if (!token) return Promise.reject(new Error("Sua sessão expirou. Entre novamente."));

  const form = new FormData();
  for (const file of selectedFiles) form.append("file", file, file.name);
  form.append("clienteId", clienteId || "");
  form.append("cicloId", cicloId || "");
  form.append("target", target || "");
  if (pecaId) form.append("pecaId", pecaId);
  if (tarefaId) form.append("tarefaId", tarefaId);
  if (bundle) form.append("bundle", "true");
  const totalBytes = selectedFiles.reduce((total, file) => total + file.size, 0);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const appId = String(appParams.appId || "");
    xhr.open("POST", `/api/apps/${encodeURIComponent(appId)}/functions/uploadDriveFile`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("X-App-Id", appId);
    if (appParams.functionsVersion) xhr.setRequestHeader("Base44-Functions-Version", String(appParams.functionsVersion));

    onProgress?.({ phase: "uploading", percent: 0, loaded: 0, total: totalBytes });
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      const percent = Math.min(99, Math.max(1, Math.round((event.loaded / event.total) * 100)));
      onProgress?.({ phase: "uploading", percent, loaded: event.loaded, total: event.total });
    };
    xhr.upload.onload = () => {
      onProgress?.({ phase: "processing", percent: 99, loaded: totalBytes, total: totalBytes });
    };
    xhr.onerror = () => reject(new Error("A conexão foi interrompida durante o envio do arquivo."));
    xhr.onabort = () => reject(new Error("O envio do arquivo foi cancelado."));
    xhr.onload = () => {
      let payload = null;
      try { payload = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch { payload = null; }
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(Object.assign(new Error(payload?.error || payload?.message || "Não foi possível enviar o arquivo ao Drive."), {
          code: payload?.code,
          status: xhr.status,
        }));
        return;
      }
      try {
        const result = functionResult(payload, "Não foi possível enviar o arquivo ao Drive.");
        onProgress?.({ phase: "done", percent: 100, loaded: totalBytes, total: totalBytes });
        resolve(result);
      } catch (error) {
        reject(error);
      }
    };
    xhr.send(form);
  });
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
    const { clienteId, cicloId, projetoId, mesReferencia } = options;
    return invokeDriveFunction("createClientDriveFolder", {
      clienteId,
      ...(cicloId ? { cicloId } : {}),
      ...(projetoId ? { projetoId } : {}),
      ...(mesReferencia ? { mesReferencia } : {}),
    }, "Não foi possível sincronizar a estrutura do Drive.");
  },

  async saveRoteiroPdf(/** @type {SaveRoteiroPdfVariables} */ options = {}) {
    const { blob, clienteId, cicloId, conversaId, pecaId, generationId, fileName, fileRole } = options;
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
      ...(generationId ? { generationId } : {}),
      ...(fileName ? { fileName } : {}),
      ...(fileRole ? { fileRole } : {}),
    }, "Não foi possível salvar o PDF no Drive.");
  },

  async uploadFile(/** @type {UploadDriveFileVariables} */ options = {}) {
    const { file, clienteId, cicloId, pecaId, tarefaId, target, onProgress } = options;
    if (!(file instanceof File) || !file.size) throw new Error("Selecione um arquivo para enviar.");
    return uploadDriveFileWithProgress({ files: [file], bundle: false, clienteId, cicloId, pecaId, tarefaId, target, onProgress });
  },

  async uploadFiles(/** @type {UploadDriveFileVariables} */ options = {}) {
    const { files, bundle = false, clienteId, cicloId, pecaId, tarefaId, target, onProgress } = options;
    const selected = Array.isArray(files) ? files.filter((file) => file instanceof File && file.size > 0) : [];
    if (!selected.length) throw new Error("Selecione ao menos um arquivo para enviar.");
    return uploadDriveFileWithProgress({ files: selected, bundle, clienteId, cicloId, pecaId, tarefaId, target, onProgress });
  },

  async reconcileLinkedFile(/** @type {ManageLinkedDriveFileVariables} */ options = {}) {
    if (!options.pecaId) throw new Error("Entregável não informado.");
    return invokeDriveFunction("manageDriveLinkedFile", { operation: "reconcile", pecaId: options.pecaId }, "Não foi possível verificar o arquivo no Drive.");
  },

  async removeLinkedFile(/** @type {ManageLinkedDriveFileVariables} */ options = {}) {
    if (!options.pecaId) throw new Error("Entregável não informado.");
    return invokeDriveFunction("manageDriveLinkedFile", { operation: "remove", pecaId: options.pecaId }, "Não foi possível remover o arquivo do entregável.");
  },
};
