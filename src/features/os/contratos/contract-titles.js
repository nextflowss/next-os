export const CONTRACT_TITLE_SUGGESTIONS = [
  "Contrato de Presta??o de Servi?os de Marketing e Comunica??o",
  "Contrato de Produ??o Audiovisual",
  "Contrato de Desenvolvimento de Sites, Sistemas e Aplicativos",
  "Contrato de Automa??o e Servi?os Digitais",
  "Contrato de Design e Produ??o Gr?fica",
  "Contrato de Consultoria, Cursos e Treinamentos",
  "Contrato de Presta??o de Servi?os Digitais",
];

function searchableProductText(product) {
  return [
    product?.nome_produto,
    product?.linha,
    product?.tipo_contrato,
    product?.descricao_operacional,
    product?.resumo_comercial,
  ].filter(Boolean).join(" ").toLocaleLowerCase("pt-BR");
}

export function suggestedContractTitle(product) {
  const text = searchableProductText(product);
  if (/audiovisual|v[i?]deo|reels|capture|visionary|filmagem|foto/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[1];
  }
  if (/site|web|sistema|aplicativo|app|software|programa[c?][a?]o/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[2];
  }
  if (/automa[c?][a?]o|intelig[e?]ncia artificial|\bia\b|engine|business flow/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[3];
  }
  if (/design|gr[a?]fic|identidade visual|branding/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[4];
  }
  if (/consultoria|curso|treinamento|mentoria/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[5];
  }
  if (/marketing|comunica[c?][a?]o|growth|essentials|tr[a?]fego|presen[c?]a/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[0];
  }
  return CONTRACT_TITLE_SUGGESTIONS[6];
}

