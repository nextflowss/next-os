export const CONTRACT_TITLE_SUGGESTIONS = [
  "Contrato de Prestação de Serviços de Marketing e Comunicação",
  "Contrato de Produção Audiovisual",
  "Contrato de Desenvolvimento de Sites, Sistemas e Aplicativos",
  "Contrato de Automação e Serviços Digitais",
  "Contrato de Design e Produção Gráfica",
  "Contrato de Consultoria, Cursos e Treinamentos",
  "Contrato de Prestação de Serviços Digitais",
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
  if (/audiovisual|v[ií]deo|reels|capture|visionary|filmagem|foto/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[1];
  }
  if (/site|web|sistema|aplicativo|app|software|programa[cç][aã]o/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[2];
  }
  if (/automa[cç][aã]o|intelig[eê]ncia artificial|\bia\b|engine|business flow/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[3];
  }
  if (/design|gr[aá]fic|identidade visual|branding/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[4];
  }
  if (/consultoria|curso|treinamento|mentoria/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[5];
  }
  if (/marketing|comunica[cç][aã]o|growth|essentials|tr[aá]fego|presen[cç]a/.test(text)) {
    return CONTRACT_TITLE_SUGGESTIONS[0];
  }
  return CONTRACT_TITLE_SUGGESTIONS[6];
}
