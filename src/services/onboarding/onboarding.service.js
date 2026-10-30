import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

async function invoke(operation) {
  try {
    return unwrapBase44FunctionResponse(
      await invokeNextOSBackendFunction("manageNextOSOnboarding", { operation }),
    );
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const onboardingService = {
  getStatus() {
    return invoke("get_status").then((result) => result?.onboarding || null);
  },
  complete() {
    return invoke("complete").then((result) => result?.onboarding || null);
  },
  skip() {
    return invoke("skip").then((result) => result?.onboarding || null);
  },
};
