import { registeredRepresentative, portalGreetingName, suggestedContractSigner } from "../../base44/shared/client-representative.ts";
function eq(a: unknown,b: unknown) { if (a !== b) throw new Error(JSON.stringify({a,b})); }
const client = {tipo_pessoa:"pj", nome:"Contato de Teste", representante_legal_nome:"Maria Helena da Silva", nome_fantasia:"Empresa Exemplo", razao_social:"Empresa Exemplo Ltda"};
Deno.test("PJ usa pessoa cadastrada e PF preserva nome individual", () => {
  eq(registeredRepresentative(client),"Maria Helena da Silva");
  eq(portalGreetingName(client),"Maria Helena da Silva");
  eq(portalGreetingName({...client,representante_legal_nome:""}),"Contato de Teste");
  eq(portalGreetingName({...client,representante_legal_nome:"Empresa Exemplo",nome:"Empresa Exemplo Ltda"}),"cliente");
  eq(portalGreetingName({tipo_pessoa:"pf",nome:"Ana Souza",nome_fantasia:"Loja Exemplo"}),"Ana");
});
Deno.test("sugestão de signatário não confunde empresa com pessoa nem altera documento emitido", () => {
  const party={tipo_pessoa:"pj",nome_legal:"Empresa Exemplo Ltda",representante_legal_nome:"Nome Antigo da Silva"};
  eq(suggestedContractSigner(client,party),"Maria Helena da Silva");
  eq(party.representante_legal_nome,"Nome Antigo da Silva");
  eq(suggestedContractSigner(null,party),"Nome Antigo da Silva");
  eq(suggestedContractSigner(null,{tipo_pessoa:"pj",nome_legal:"Empresa Exemplo Ltda"}),"");
  eq(suggestedContractSigner(null,{tipo_pessoa:"pf",nome_legal:"Ana Souza"}),"Ana Souza");
});
