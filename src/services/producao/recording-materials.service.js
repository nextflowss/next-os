import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

async function invoke(operation, payload = {}) {
  return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction("manageRecordingMaterials", {
    operation,
    ...payload,
  }));
}

export const recordingMaterialsService = {
  list(recordingTaskId) {
    return invoke("list", { recordingTaskId });
  },
  release(recordingTaskId, folderId) {
    return invoke("release", { recordingTaskId, folderId });
  },
};
