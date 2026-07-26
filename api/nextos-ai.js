import { createClient } from "@base44/sdk";
import { executeGateway, openAiCompletion } from "../gateway/handler.js";

export const config = { api: { bodyParser: { sizeLimit: "96kb" } } };

function setHeaders(response, headers) {
  Object.entries(headers).forEach(([name, value]) => response.setHeader(name, value));
}

export default async function nextosAiGateway(request, response) {
  const env = process.env;
  const result = await executeGateway({
    method: request.method,
    headers: request.headers,
    body: request.body,
    env,
    validateUser: async (token) => {
      const client = createClient({ appId: env.NEXTOS_BASE44_APP_ID, token, requiresAuth: false });
      return client.auth.me();
    },
    complete: (completion) => openAiCompletion(completion, env),
  });
  setHeaders(response, result.headers);
  response.status(result.status).json(result.payload);
}
