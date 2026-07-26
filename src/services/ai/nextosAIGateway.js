import { appParams } from "@/lib/app-params";

const GATEWAY_PATH = "/api/nextos-ai";

function getBase44AccessToken() {
  if (typeof window === "undefined") return appParams.token || null;
  return window.localStorage.getItem("base44_access_token") || window.localStorage.getItem("token") || appParams.token || null;
}

export async function invokeNextosAI(operation, payload) {
  const token = getBase44AccessToken();
  if (!token) throw new Error("Sua sessão expirou. Entre novamente para usar a IA.");

  const response = await fetch(GATEWAY_PATH, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ operation, ...payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Serviço de IA indisponível. Tente novamente.");
  return data.data ?? data.content;
}

export async function isNextosAIGatewayReady() {
  const response = await fetch(GATEWAY_PATH, { method: "GET" });
  const data = await response.json().catch(() => ({}));
  return response.ok && data.ready === true;
}
