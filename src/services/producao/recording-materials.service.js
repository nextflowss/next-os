import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

const cache = new Map();
const inFlight = new Map();
const listeners = new Map();

async function invoke(operation, payload = {}) {
  return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("manageRecordingMaterials", {
    operation,
    ...payload,
  }));
}

function publish(recordingTaskId, result) {
  const taskId = String(recordingTaskId || "").trim();
  if (!taskId || !result) return result;
  cache.set(taskId, result);
  for (const listener of listeners.get(taskId) || []) {
    try { listener(result); } catch { /* listener local não derruba o fluxo */ }
  }
  return result;
}

async function fetchList(recordingTaskId, { force = false } = {}) {
  const taskId = String(recordingTaskId || "").trim();
  if (!taskId) return { folders: [], editingTask: null };

  if (!force && cache.has(taskId)) return cache.get(taskId);
  if (inFlight.has(taskId)) return inFlight.get(taskId);

  const request = invoke("list", { recordingTaskId: taskId })
    .then((result) => publish(taskId, result))
    .finally(() => inFlight.delete(taskId));

  inFlight.set(taskId, request);
  return request;
}

export const recordingMaterialsService = {
  peek(recordingTaskId) {
    return cache.get(String(recordingTaskId || "").trim()) || null;
  },

  list(recordingTaskId) {
    return fetchList(recordingTaskId);
  },

  refresh(recordingTaskId) {
    return fetchList(recordingTaskId, { force: true });
  },

  async release(recordingTaskId, folderId) {
    const taskId = String(recordingTaskId || "").trim();
    const result = await invoke("release", { recordingTaskId: taskId, folderId });
    return publish(taskId, result);
  },

  subscribe(recordingTaskId, listener) {
    const taskId = String(recordingTaskId || "").trim();
    if (!taskId || typeof listener !== "function") return () => {};
    if (!listeners.has(taskId)) listeners.set(taskId, new Set());
    listeners.get(taskId).add(listener);
    return () => {
      const group = listeners.get(taskId);
      group?.delete(listener);
      if (group?.size === 0) listeners.delete(taskId);
    };
  },

  markChanged(recordingTaskId) {
    const taskId = String(recordingTaskId || "").trim();
    if (!taskId) return Promise.resolve(null);
    cache.delete(taskId);
    if (!listeners.get(taskId)?.size) return Promise.resolve(null);
    return fetchList(taskId, { force: true });
  },

  clear(recordingTaskId) {
    const taskId = String(recordingTaskId || "").trim();
    if (taskId) cache.delete(taskId);
    else cache.clear();
  },
};
