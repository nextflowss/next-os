import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { appParams } from "@/lib/app-params";
import { captureOperationalError } from "@/services/diagnostics/diagnostic-events.service";
import { reconcileConfirmedBatch } from "@/services/access/operational-cache";

/** @typedef {{ clienteId?: string, cicloId?: string, projetoId?: string, mesReferencia?: string }} DriveStructureVariables */
/** @typedef {{ blob?: Blob, clienteId?: string, cicloId?: string, conversaId?: string, pecaId?: string, generationId?: string, fileName?: string, fileRole?: "cliente" | "producao", replaceExisting?:boolean, contentHash?:string }} SaveRoteiroPdfVariables */
/** @typedef {{ phase: "uploading" | "processing" | "done", percent: number, loaded?: number, total?: number }} DriveUploadProgress */
/** @typedef {{ file?: File, files?: File[], bundle?: boolean, clienteId?: string, cicloId?: string, projetoId?: string, pecaId?: string, tarefaId?: string, target?: "scripts" | "raw_video" | "raw_photos" | "projects" | "deliverables" | "deliverables_flyer" | "deliverables_video" | "project_materials" | "project_deliverables" | "assets", onProgress?: (progress: DriveUploadProgress) => void }} UploadDriveFileVariables */
/** @typedef {{ pecaId?: string }} ManageLinkedDriveFileVariables */

function functionResult(response, fallbackMessage) {
  const data = response?.data ?? response;
  if (data?.error) {
    const error = Object.assign(new Error(data.error || fallbackMessage), {
      code: data.code,
      correlation_id: data.correlation_id,
      etapa: data.etapa,
      google_status: data.google_status,
      google_motivo: data.google_motivo,
    });
    throw error;
  }
  return data;
}

function currentAccessToken() {
  if (typeof window === "undefined") return appParams.token || "";
  return appParams.token
    || window.localStorage?.getItem("base44_access_token")
    || "";
}

function createUploadId() {
  return globalThis.crypto?.randomUUID?.() || `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function transientDriveControlError(error) {
  const rawStatus = error?.status ?? error?.response?.status ?? error?.data?.status;
  if (rawStatus === undefined || rawStatus === null || rawStatus === "") return false;
  const status = Number(rawStatus);
  return status === 0
    || status === 408
    || status === 429
    || status === 502
    || status === 503
    || status === 504
    || status >= 500;
}

function driveControlRetryDelay(attempt) {
  return Math.min(300 * (2 ** attempt), 1_200);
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

// No iPhone, partes menores reduzem o risco de a suspensão do Safari
// interromper 32 MB de envio numa única solicitação. Todos os tamanhos
// permanecem múltiplos de 256 KiB, como exige o upload resumível do Drive.
function resumableChunkBytes() {
  const userAgent = typeof navigator !== "undefined" ? String(navigator.userAgent || "") : "";
  return /iPhone|iPad|iPod/i.test(userAgent) ? 8 * 1024 * 1024 : 32 * 1024 * 1024;
}

function resumableChunkRequest({ sessionUrl, blob, start, total, onProgress }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const end = start + blob.size - 1;
    xhr.open("PUT", sessionUrl);
    xhr.setRequestHeader("Content-Type", blob.type || "application/octet-stream");
    xhr.setRequestHeader("Content-Range", `bytes ${start}-${end}/${total}`);
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const loaded = Math.min(total, start + event.loaded);
      const percent = Math.min(99, Math.max(1, Math.round((loaded / total) * 100)));
      onProgress?.({ phase: "uploading", percent, loaded, total });
    };
    xhr.onerror = () => reject(Object.assign(new Error("A conexão foi interrompida durante o envio."), { retryable: true, status: 0 }));
    xhr.onabort = () => reject(Object.assign(new Error("O envio foi interrompido."), { retryable: true, status: 0 }));
    xhr.onload = () => {
      let payload = null;
      try { payload = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch { payload = null; }
      if (xhr.status === 308) {
        resolve({ complete: false, payload: null });
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ complete: true, payload });
        return;
      }
      reject(Object.assign(new Error(payload?.error?.message || "O Google Drive recusou uma parte do arquivo."), { status: xhr.status, retryable: xhr.status >= 500 || xhr.status === 408 || xhr.status === 429 }));
    };
    xhr.send(blob);
  });
}

function queryResumableOffset(sessionUrl, total) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", sessionUrl);
    xhr.setRequestHeader("Content-Range", `bytes */${total}`);
    xhr.onerror = () => reject(Object.assign(new Error("Não foi possível consultar o progresso do upload."), { retryable: true, status: 0 }));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        let payload = null;
        try { payload = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch { payload = null; }
        resolve({ complete: true, offset: total, payload });
        return;
      }
      if (xhr.status === 308) {
        const range = String(xhr.getResponseHeader("Range") || "");
        const match = range.match(/bytes=0-(\d+)/i);
        resolve({ complete: false, offset: match ? Number(match[1]) + 1 : 0, payload: null });
        return;
      }
      reject(Object.assign(new Error("Não foi possível retomar o upload no Google Drive."), { status: xhr.status }));
    };
    xhr.send();
  });
}

async function recoverCompletedResumableUpload({ clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId, fileSize, onProgress }) {
  onProgress?.({ phase: "recovering", percent: 99, loaded: fileSize, total: fileSize });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await invokeDriveFunction("uploadDriveFile", {
        action: "recover_resumable",
        clienteId,
        cicloId,
        projetoId,
        pecaId,
        tarefaId,
        target,
        uploadId,
      }, "Não foi possível confirmar o arquivo que já chegou ao Google Drive.");
    } catch (error) {
      const code = String(error?.code || "");
      const status = Number(error?.status || 0);
      const retryable = code === "DRIVE_UPLOAD_RECOVERY_PENDING"
        || status === 0
        || status === 408
        || status === 409
        || status === 429
        || status >= 500;
      if (!retryable || attempt === 3) break;
      await new Promise((resolve) => setTimeout(resolve, 350 * (2 ** attempt)));
    }
  }
  return null;
}

async function uploadSingleFileResumable({ file, clienteId, cicloId, projetoId, pecaId, tarefaId, target, onProgress, uploadId = createUploadId(), onDiagnosticPhase }) {
  onDiagnosticPhase?.("init_resumable");
  onProgress?.({ phase: "processing", percent: 0, loaded: 0, total: file.size });
  let session = null;
  let initError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      session = await invokeDriveFunction("uploadDriveFile", {
        action: "init_resumable",
        clienteId,
        cicloId,
        projetoId,
        pecaId,
        tarefaId,
        target,
        uploadId,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        fileSize: file.size,
      }, "Não foi possível preparar o envio ao Google Drive.");
      break;
    } catch (error) {
      initError = error;
      if (!transientDriveControlError(error) || attempt === 2) throw error;
      await waitForForegroundAndNetwork();
      await new Promise((resolve) => setTimeout(resolve, driveControlRetryDelay(attempt)));
    }
  }
  if (!session && initError) throw initError;

  const sessionUrl = String(session?.sessionUrl || "");
  if (!sessionUrl) throw new Error("O Google Drive não retornou uma sessão de upload.");
  onDiagnosticPhase?.("transferencia");

  let offset = 0;
  let uploaded = null;
  while (offset < file.size) {
    let sent = false;
    let lastError = null;
    for (let attempt = 0; attempt < 3 && !sent; attempt += 1) {
      if (attempt > 0) {
        await waitForForegroundAndNetwork(6_000);
        try {
          const state = await queryResumableOffset(sessionUrl, file.size);
          if (state.complete) {
            uploaded = state.payload;
            offset = file.size;
            sent = true;
            break;
          }
          if (Number.isFinite(state.offset) && state.offset >= 0) offset = state.offset;
        } catch {
          // Se a consulta falhar, tentamos novamente a mesma faixa.
        }
      }
      if (offset >= file.size) break;
      const retryEnd = Math.min(file.size, offset + resumableChunkBytes());
      const retryChunk = file.slice(offset, retryEnd, file.type || "application/octet-stream");
      try {
        const result = await resumableChunkRequest({ sessionUrl, blob: retryChunk, start: offset, total: file.size, onProgress });
        if (result.complete) uploaded = result.payload;
        offset = retryEnd;
        sent = true;
      } catch (error) {
        lastError = error;
        const status = Number(error?.status || 0);
        if (!(error?.retryable === true || status === 0 || status === 404 || status === 410 || status === 408 || status === 429 || status >= 500)) throw error;
      }
    }
    if (!sent && lastError) {
      const recovered = await recoverCompletedResumableUpload({
        clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId,
        fileSize: file.size, onProgress,
      });
      if (recovered) {
        onProgress?.({ phase: "done", percent: 100, loaded: file.size, total: file.size });
        return recovered;
      }
      throw lastError;
    }
  }

  if (!uploaded?.id) {
    try {
      const state = await queryResumableOffset(sessionUrl, file.size);
      uploaded = state.payload;
    } catch {
      uploaded = null;
    }
  }
  if (!uploaded?.id) {
    const recovered = await recoverCompletedResumableUpload({
      clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId,
      fileSize: file.size, onProgress,
    });
    if (recovered) {
      onProgress?.({ phase: "done", percent: 100, loaded: file.size, total: file.size });
      return recovered;
    }
    throw new Error("O Google Drive recebeu o arquivo, mas o Next não conseguiu confirmar a finalização.");
  }

  onDiagnosticPhase?.("finalize_resumable");
  onProgress?.({ phase: "processing", percent: 99, loaded: file.size, total: file.size });
  let result = null;
  let finalizeError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      result = await invokeDriveFunction("uploadDriveFile", {
        action: "finalize_resumable",
        clienteId,
        cicloId,
        projetoId,
        pecaId,
        tarefaId,
        target,
        uploadId,
        fileId: uploaded.id,
      }, "O arquivo foi enviado, mas não foi possível vinculá-lo ao entregável.");
      break;
    } catch (error) {
      finalizeError = error;
      const status = Number(error?.status || 0);
      const code = String(error?.code || "");
      const retryable = status === 0
        || status === 404
        || status === 409
        || status === 408
        || status === 429
        || status >= 500
        || ["DRIVE_FILE_NOT_FOUND", "DRIVE_FILE_CONTEXT_MISMATCH"].includes(code);
      if (!retryable || attempt === 1) break;
      await waitForForegroundAndNetwork(3_000);
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  if (!result) {
    const recovered = await recoverCompletedResumableUpload({
      clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId,
      fileSize: file.size, onProgress,
    });
    if (recovered) {
      onProgress?.({ phase: "done", percent: 100, loaded: file.size, total: file.size });
      return recovered;
    }
    throw finalizeError || new Error("O arquivo foi enviado, mas o vínculo com o entregável não foi confirmado.");
  }
  onProgress?.({ phase: "done", percent: 100, loaded: file.size, total: file.size });
  return result;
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
  let diagnosticStage = "preparacao";
  const setStage = (stage) => { diagnosticStage = stage; };
  const safeProgress = (progress) => {
    if (progress?.phase === "recovering") diagnosticStage = "recuperacao";
    onProgress?.(progress);
  };
  try {
    return await executeDriveUpload();
  } catch (error) {
    if (error && typeof error === "object") {
      error.nextosUploadStage = diagnosticStage;
      error.nextosUploadId = uploadId;
    }
    const extension = String(selectedFiles[0]?.type || "").split("/")[0].toLowerCase();
    captureOperationalError(error, {
      modulo: "drive",
      operacao: "upload_arquivo",
      origem: "interface",
      etapa: error?.etapa || diagnosticStage,
      correlation_id: error?.correlation_id || uploadId,
      referencia_tipo: pecaId ? "PecaConteudo" : tarefaId ? "Tarefa" : "Drive",
      referencia_id: pecaId || tarefaId || "-",
      google_status: error?.google_status || 0,
      google_motivo: error?.google_motivo || "-",
      contexto: {
        fileCount: selectedFiles.length,
        fileSizeBytes: selectedFiles.reduce((sum, file) => sum + Number(file.size || 0), 0),
        mimeCategory: ["video", "image", "application"].includes(extension) ? extension : "other",
        uploadMode: selectedFiles.length === 1 && !bundle ? "resumable" : "multipart",
        phase: diagnosticStage,
      },
    });
    throw error;
  }
  async function executeDriveUpload() {
    if (!bundle && selectedFiles.length === 1 && typeof XMLHttpRequest !== "undefined") {
      return uploadSingleFileResumable({
        file: selectedFiles[0], clienteId, cicloId, projetoId,
        pecaId, tarefaId, target, onProgress: safeProgress,
        uploadId, onDiagnosticPhase: setStage,
      });
    }
    diagnosticStage = "multipart_upload";
  if (typeof XMLHttpRequest === "undefined") {
    if (bundle || selectedFiles.length !== 1) throw new Error("O envio em álbum exige um navegador compatível.");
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
      const rawStatus = error?.status;
      const hasStatus = rawStatus !== undefined && rawStatus !== null && rawStatus !== "";
      const status = hasStatus ? Number(rawStatus) : NaN;
      const retryable = error?.retryable === true || (hasStatus && (
        status === 0 || status === 408 || status === 429 || status === 502 || status === 503 || status === 504
      ));
      if (!retryable || attempt === 2) throw error;
    }
  }
  throw lastError || new Error("Não foi possível enviar o arquivo ao Drive.");
  }
}

async function invokeDriveFunction(functionName, payload, fallbackMessage) {
  try {
    return functionResult(await invokeNextOSBackendFunction(functionName, payload), fallbackMessage);
  } catch (caught) {
    const data = caught?.response?.data;
    if (data?.error) {
      throw Object.assign(new Error(data.error), {
        code: data.code,
        status: caught.response?.status,
        correlation_id: data.correlation_id,
        etapa: data.etapa,
        google_status: data.google_status,
        google_motivo: data.google_motivo,
      });
    }
    if (caught instanceof Error) throw caught;
    throw new Error(fallbackMessage);
  }
}

function uploadRoteiroPdfMultipart({ pdf, clienteId, cicloId, conversaId, pecaId, generationId, fileName, fileRole, replaceExisting, contentHash }) {
  const token = currentAccessToken();
  const appId = String(appParams.appId || "");
  if (!token || !appId || typeof XMLHttpRequest === "undefined") return null;

  const form = new FormData();
  form.append("pdf", pdf, pdf.name);
  form.append("clienteId", String(clienteId || ""));
  form.append("cicloId", String(cicloId || ""));
  form.append("conversaId", String(conversaId || ""));
  if (pecaId) form.append("pecaId", String(pecaId));
  if (generationId) form.append("generationId", String(generationId));
  if (fileName) form.append("fileName", String(fileName));
  if (fileRole) form.append("fileRole", String(fileRole));
  if (replaceExisting) { form.append("replaceExisting", "true"); form.append("contentHash", String(contentHash || "")); }

  // Use o mesmo endpoint autenticado dos outros uploads do Next OS.
  // O navegador define o boundary multipart; não forçar Content-Type.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/apps/${encodeURIComponent(appId)}/functions/saveRoteiroPdfToDrive`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("X-App-Id", appId);
    if (appParams.functionsVersion) xhr.setRequestHeader("Base44-Functions-Version", String(appParams.functionsVersion));
    xhr.timeout = 120_000;
    xhr.onerror = () => reject(Object.assign(new Error("A conexão foi interrompida durante o envio do PDF. Tente novamente."), { code: "PDF_UPLOAD_NETWORK_ERROR", status: 0 }));
    xhr.ontimeout = () => reject(Object.assign(new Error("O envio do PDF demorou mais que o esperado. Confira o Drive antes de tentar novamente."), { code: "PDF_UPLOAD_TIMEOUT", status: 408 }));
    xhr.onabort = () => reject(Object.assign(new Error("O envio do PDF foi interrompido."), { code: "PDF_UPLOAD_INTERRUPTED", status: 0 }));
    xhr.onload = () => {
      let payload = null;
      try { payload = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch { payload = null; }
      const body = payload?.data ?? payload;
      if (xhr.status < 200 || xhr.status >= 300) {
        const safeMessage = typeof body?.error === "string" ? body.error
          : typeof body?.message === "string" ? body.message
            : "O Next OS não conseguiu salvar o PDF no Drive.";
        reject(Object.assign(new Error(safeMessage), {
          code: typeof body?.code === "string" ? body.code : "PDF_UPLOAD_FAILED",
          status: xhr.status,
        }));
        return;
      }
      try {
        const result = functionResult(payload, "Não foi possível confirmar o PDF salvo no Drive.");
        if (!result?.fileId || !result?.webViewLink) {
          throw Object.assign(new Error("O Drive não confirmou o arquivo salvo. Verifique a pasta antes de tentar novamente."), { code: "PDF_SAVE_UNCONFIRMED" });
        }
        resolve(result);
      } catch (caught) {
        reject(caught);
      }
    };
    xhr.send(form);
  });
}

const inFlightDriveStructures = new Map();
const inFlightPhotoAlbums = new Map();

export const driveService = {
  async ensureClientStructure(/** @type {DriveStructureVariables} */ options = {}) {
    const { clienteId, cicloId, projetoId, mesReferencia } = options;
    const key = [clienteId || "", cicloId || "", projetoId || "", mesReferencia || ""].join(":");
    if (inFlightDriveStructures.has(key)) return inFlightDriveStructures.get(key);
    const operation = invokeDriveFunction("createClientDriveFolder", {
      clienteId,
      ...(cicloId ? { cicloId } : {}),
      ...(projetoId ? { projetoId } : {}),
      ...(mesReferencia ? { mesReferencia } : {}),
    }, "Não foi possível sincronizar a estrutura do Drive.");
    inFlightDriveStructures.set(key, operation);
    try {
      const result = await operation;
      await Promise.all([
        result?.cliente ? reconcileConfirmedBatch("Cliente", [result.cliente]) : Promise.resolve(),
        result?.ciclo ? reconcileConfirmedBatch("CicloMensal", [result.ciclo]) : Promise.resolve(),
        result?.projeto ? reconcileConfirmedBatch("Projeto", [result.projeto]) : Promise.resolve(),
      ]);
      return result;
    } finally {
      if (inFlightDriveStructures.get(key) === operation) inFlightDriveStructures.delete(key);
    }
  },

  async saveRoteiroPdf(/** @type {SaveRoteiroPdfVariables} */ options = {}) {
    const { blob, clienteId, cicloId, conversaId, pecaId, generationId, fileName, fileRole, replaceExisting, contentHash } = options;
    if (!(blob instanceof Blob)) throw new Error("O PDF ainda não está disponível.");
    const safeName = fileName || "roteiro.pdf";
    const pdf = blob instanceof File
      ? blob
      : new File([blob], safeName, { type: "application/pdf" });
    const nativeUpload = uploadRoteiroPdfMultipart({
      pdf, clienteId, cicloId, conversaId, pecaId, generationId, fileName, fileRole, replaceExisting, contentHash,
    });
    if (nativeUpload) return nativeUpload;
    return invokeDriveFunction("saveRoteiroPdfToDrive", {
      pdf,
      clienteId,
      cicloId,
      conversaId,
      ...(pecaId ? { pecaId } : {}),
      ...(generationId ? { generationId } : {}),
      ...(fileName ? { fileName } : {}),
      ...(fileRole ? { fileRole } : {}),
      ...(replaceExisting ? { replaceExisting: "true", contentHash } : {}),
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

  async recoverResumableUpload(/** @type {{clienteId?:string, cicloId?:string, projetoId?:string, pecaId?:string, tarefaId?:string, target?:string, uploadId?:string}} */ { clienteId, cicloId, projetoId, pecaId, tarefaId, target, uploadId } = {}) {
    if (!uploadId || !pecaId || !clienteId || (!cicloId && !projetoId)) {
      throw new Error("Não há upload anterior identificável para recuperar.");
    }
    return invokeDriveFunction("uploadDriveFile", {
      action: "recover_resumable", clienteId, cicloId, projetoId,
      pecaId, tarefaId, target, uploadId,
    }, "Não foi possível recuperar a tentativa anterior.");
  },

  async recoverPieceFinal(/** @type {UploadDriveFileVariables} */ options = {}) {
    const { clienteId, cicloId, projetoId, pecaId, tarefaId, target } = options;
    if (!pecaId) throw new Error("Entregável não informado.");
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await invokeDriveFunction("uploadDriveFile", {
          action: "recover_piece_final",
          clienteId,
          cicloId,
          projetoId,
          pecaId,
          tarefaId,
          target,
        }, "Não foi possível recuperar o arquivo final já enviado.");
      } catch (error) {
        lastError = error;
        if (!transientDriveControlError(error) || attempt === 2) throw error;
        await waitForForegroundAndNetwork();
        await new Promise((resolve) => setTimeout(resolve, driveControlRetryDelay(attempt)));
      }
    }
    throw lastError || new Error("Não foi possível recuperar o arquivo final já enviado.");
  },

  async discoverPhotoAlbum(/** @type {{ pecaId?: string, empresaId?: string }} */ options = {}) {
    const { pecaId, empresaId } = options;
    if (!pecaId) throw new Error("Entregável não informado.");
    const key = JSON.stringify([empresaId || "", pecaId]);
    if (inFlightPhotoAlbums.has(key)) return inFlightPhotoAlbums.get(key);
    const operation = invokeDriveFunction("manageDriveLinkedFile", {
      operation: "discover_album", pecaId, ...(empresaId ? { empresaId } : {}),
    }, "Não foi possível localizar o álbum de fotos.");
    inFlightPhotoAlbums.set(key, operation);
    try { return await operation; }
    finally { if (inFlightPhotoAlbums.get(key) === operation) inFlightPhotoAlbums.delete(key); }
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
