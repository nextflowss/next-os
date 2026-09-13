import { base44 } from "@/api/base44Client";
import { appParams } from "@/lib/app-params";

/** @typedef {{ clienteId?: string, cicloId?: string, projetoId?: string, mesReferencia?: string }} DriveStructureVariables */
/** @typedef {{ blob?: Blob, clienteId?: string, cicloId?: string, conversaId?: string, pecaId?: string, generationId?: string, fileName?: string, fileRole?: "cliente" | "producao" }} SaveRoteiroPdfVariables */
/** @typedef {{ phase: "uploading" | "processing" | "done", percent: number, loaded?: number, total?: number }} DriveUploadProgress */
/** @typedef {{ file?: File, files?: File[], bundle?: boolean, clienteId?: string, cicloId?: string, projetoId?: string, pecaId?: string, tarefaId?: string, target?: "scripts" | "raw_video" | "raw_photos" | "projects" | "deliverables" | "deliverables_flyer" | "deliverables_video" | "project_materials" | "project_deliverables" | "assets", onProgress?: (progress: DriveUploadProgress) => void }} UploadDriveFileVariables */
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

function createUploadId() {
  return globalThis.crypto?.randomUUID?.() || `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function waitForForegroundAndNetwork(timeoutMs = 30_000) {
  if (typeof window === "undefined" || typeof document === "undefined") return Promise.resolve();
  if (document.visibilityState === "visible" && navigator.onLine !== false) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled || document.visibilityState !== "visible" || navigator.onLine === false) return;
      settled = true;
      window.removeEventListener("online", done);
      document.removeEventListener("visibilitychange", done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("online", done);
      document.removeEventListener("visibilitychange", done);
      resolve();
    }, timeoutMs);
    window.addEventListener("online", done);
    document.addEventListener("visibilitychange", done);
  });
}

function uploadDriveFileAttempt({ selectedFiles, bundle, clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId, onProgress, totalBytes }) {
  const token = currentAccessToken();
  if (!token) return Promise.reject(Object.assign(new Error("Sua sessão expirou. Entre novamente."), { status: 401 }));
  const form = new FormData();
  for (const file of selectedFiles) form.append("file", file, file.name);
  form.append("clienteId", clienteId || "");
  form.append("cicloId", cicloId || "");
  form.append("projetoId", projetoId || "");
  form.append("target", target || "");
  form.append("uploadId", uploadId);
  if (pecaId) form.append("pecaId", pecaId);
  if (tarefaId) form.append("tarefaId", tarefaId);
  if (bundle) form.append("bundle", "true");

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
    xhr.upload.onload = () => onProgress?.({ phase: "processing", percent: 99, loaded: totalBytes, total: totalBytes });
    xhr.onerror = () => reject(Object.assign(new Error("A conexão foi interrompida durante o envio do arquivo."), { status: 0, retryable: true }));
    xhr.onabort = () => reject(Object.assign(new Error("O envio do arquivo foi interrompido."), { status: 0, retryable: true }));
    xhr.onload = () => {
      let payload = null;
      try { payload = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch { payload = null; }
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(Object.assign(new Error(payload?.error || payload?.message || "Não foi possível enviar o arquivo ao Drive."), { code: payload?.code, status: xhr.status }));
        return;
      }
      try { resolve(functionResult(payload, "Não foi possível enviar o arquivo ao Drive.")); }
      catch (error) { reject(error); }
    };
    xhr.send(form);
  });
}

async function uploadDriveFileWithProgress({ files, bundle = false, clienteId, cicloId, projetoId, pecaId, tarefaId, target, onProgress }) {
  const selectedFiles = Array.isArray(files) ? files.filter((file) => file instanceof File && file.size > 0) : [];
  if (!selectedFiles.length) throw new Error("Selecione ao menos um arquivo para enviar.");
  const uploadId = createUploadId();
  if (typeof XMLHttpRequest === "undefined") {
    if (selectedFiles.length !== 1) throw new Error("O envio múltiplo exige um navegador compatível.");
    return invokeDriveFunction("uploadDriveFile", {
      file: selectedFiles[0], clienteId, cicloId, projetoId, target, uploadId,
      ...(pecaId ? { pecaId } : {}), ...(tarefaId ? { tarefaId } : {}),
    }, "Não foi possível enviar o arquivo ao Drive.");
  }
  const totalBytes = selectedFiles.reduce((total, file) => total + file.size, 0);
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) {
      onProgress?.({ phase: "processing", percent: 0, loaded: 0, total: totalBytes });
      await waitForForegroundAndNetwork();
    }
    try {
      const result = await uploadDriveFileAttempt({ selectedFiles, bundle, clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId, onProgress, totalBytes });
      onProgress?.({ phase: "done", percent: 100, loaded: totalBytes, total: totalBytes });
      return result;
    } catch (error) {
      lastError = error;
      const status = Number(error?.status || 0);
      const retryable = error?.retryable === true || status === 0 || status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
      if (!retryable || attempt === 2) throw error;
    }
  }
  throw lastError || new Error("Não foi possível enviar o arquivo ao Drive.");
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
    const { file, clienteId, cicloId, projetoId, pecaId, tarefaId, target, onProgress } = options;
    if (!(file instanceof File) || !file.size) throw new Error("Selecione um arquivo para enviar.");
    return uploadDriveFileWithProgress({ files: [file], bundle: false, clienteId, cicloId, projetoId, pecaId, tarefaId, target, onProgress });
  },

  async uploadFiles(/** @type {UploadDriveFileVariables} */ options = {}) {
    const { files, bundle = false, clienteId, cicloId, projetoId, pecaId, tarefaId, target, onProgress } = options;
    const selected = Array.isArray(files) ? files.filter((file) => file instanceof File && file.size > 0) : [];
    if (!selected.length) throw new Error("Selecione ao menos um arquivo para enviar.");
    return uploadDriveFileWithProgress({ files: selected, bundle, clienteId, cicloId, projetoId, pecaId, tarefaId, target, onProgress });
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
