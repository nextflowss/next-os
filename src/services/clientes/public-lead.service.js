import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

export const publicLeadService = {
  async capture(payload) {
    try {
      return unwrapBase44FunctionResponse(await base44.functions.invoke("capturePublicLead", payload));
    } catch (error) {
      throw normalizeBase44FunctionError(error);
    }
  },
};
