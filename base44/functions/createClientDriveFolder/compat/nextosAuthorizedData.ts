// Compatibilidade: usa o mesmo handler autorizado da funcao principal.
// Evita divergencia de regras entre a rota direta e o roteador legado.
export * from "../../../shared/function-handlers/nextosAuthorizedData.ts";
export { default } from "../../../shared/function-handlers/nextosAuthorizedData.ts";
