// Registra o contexto antes de qualquer chamada ao Google.
// Falhas não liberam a chave: a reconexão e a nova tentativa são ações manuais.
export function claimDriveAutoSetupAttempt(attemptedKeys, key) {
  if (!key || attemptedKeys.has(key)) return false;
  attemptedKeys.add(key);
  return true;
}
