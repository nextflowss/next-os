import { getCurrentAccessProfile } from "@/security/access-session";

// Só compartilha trabalho ainda em andamento, nunca resultados já concluídos.
// A própria identidade do perfil separa usuário, empresa e troca de sessão.
const requestsByProfile = new WeakMap();

export default function roteiroInflight(key, operation) {
  const profile = getCurrentAccessProfile();
  if (!profile || typeof profile !== "object") return operation();
  let pending = requestsByProfile.get(profile);
  if (!pending) {
    pending = new Map();
    requestsByProfile.set(profile, pending);
  }
  const requestKey = JSON.stringify(key);
  if (pending.has(requestKey)) return pending.get(requestKey);
  const request = Promise.resolve().then(operation);
  pending.set(requestKey, request);
  const clear = () => { if (pending.get(requestKey) === request) pending.delete(requestKey); };
  request.then(clear, clear);
  return request;
}