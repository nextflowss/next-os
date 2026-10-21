// Regras puras compartilhadas entre a interface e o gateway financeiro do Next OS.
export const SPLIT_ROLES = [
  "Estratégia e operação", "Coordenação de produção", "Planejamento", "Roteirista",
  "Videomaker", "Editor de vídeo", "Piloto de drone", "Fotógrafo", "Motion designer",
  "Designer gráfico", "Designer de identidade visual", "Designer UI/UX", "Web designer",
  "Social media", "Gestor de tráfego pago", "Copywriter", "Criador de conteúdo",
  "Desenvolvedor", "Desenvolvedor front-end", "Desenvolvedor back-end",
  "Desenvolvedor de aplicativos", "Especialista em IA", "Especialista em automações",
  "Integrador de APIs", "Consultor", "Gestor de projetos", "Implantador de sistemas",
  "Especialista em CRM/ERP", "Instrutor/Treinamento", "Analista de dados",
  "Suporte e manutenção", "Produção gráfica", "Atendimento", "Outro",
] as const;

export const SPLIT_PRESETS = {
  audiovisual: { label: "Audiovisual", lines: [
    ["Videomaker", 25], ["Editor de vídeo", 30], ["Estratégia e operação", 15],
  ] },
  audiovisual_drone: { label: "Audiovisual com drone", lines: [
    ["Videomaker", 25], ["Editor de vídeo", 25], ["Estratégia e operação", 15], ["Piloto de drone", 15],
  ] },
  trafego: { label: "Tráfego pago", lines: [
    ["Gestor de tráfego pago", 30], ["Estratégia e operação", 15], ["Designer gráfico", 10],
  ] },
  social: { label: "Conteúdo / redes sociais", lines: [
    ["Social media", 25], ["Designer gráfico", 20], ["Estratégia e operação", 15],
  ] },
  sites: { label: "Sites e landing pages", lines: [
    ["Desenvolvedor", 35], ["Designer UI/UX", 15], ["Estratégia e operação", 15],
  ] },
  sistemas: { label: "Sistemas e apps", lines: [
    ["Desenvolvedor", 40], ["Designer UI/UX", 10], ["Gestor de projetos", 15],
  ] },
  automacoes: { label: "IA e automações", lines: [
    ["Especialista em IA", 30], ["Especialista em automações", 25], ["Estratégia e operação", 15],
  ] },
  implantacao: { label: "Implantação e consultoria", lines: [
    ["Implantador de sistemas", 30], ["Consultor", 25], ["Estratégia e operação", 10],
  ] },
  design: { label: "Design e identidade visual", lines: [
    ["Designer gráfico", 40], ["Estratégia e operação", 15],
  ] },
  consultoria: { label: "Consultoria e treinamento", lines: [
    ["Consultor", 40], ["Instrutor/Treinamento", 15], ["Estratégia e operação", 10],
  ] },
} as const;

export function presetForProduct(product: any) {
  const raw = [product?.nome_produto, product?.slug, ...(product?.servicos_incluidos || []), ...(product?.recursos_projeto || [])].join(" ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const name = [product?.nome_produto, product?.slug].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/drone|aerea|skyline|visionary/.test(raw)) return "audiovisual_drone";
  if (/sistema\/app|app personalizado|desenvolvimento de sistema/.test(name)) return "sistemas";
  if (/implantacao|consultoria de sistemas|grow setup/.test(name)) return "implantacao";
  if (/identidade visual|design grafico|redesign/.test(name)) return "design";
  if (/sites|landing|web start/.test(name)) return "sites";
  if (/next ai engine|setup ai|automacao|agente|whatsapp/.test(name)) return "automacoes";
  if (/trafego|midia paga|ads|campanha|remarketing/.test(raw)) return "trafego";
  if (/\bia\b|automac|agente|bot|whatsapp/.test(raw) && !/reels|audiovisual|captac/.test(raw)) return "automacoes";
  if (/app personalizado|sistema\/app|front.end|back.end|banco de dados/.test(raw)) return "sistemas";
  if (/site|landing|pagina de vendas|web start/.test(raw)) return "sites";
  if (/implantac|consultoria de sistema|erp|crm/.test(raw)) return "implantacao";
  if (/identidade visual|logotipo|design grafico|redesign/.test(raw)) return "design";
  if (/consultoria|treinamento|curso/.test(raw)) return "consultoria";
  if (/reels|captac|edicao|audiovisual|videomaker/.test(raw)) return "audiovisual";
  if (/social|story|conteudo|publicac|calendario editorial/.test(raw)) return "social";
  return "audiovisual";
}

export function moneyCents(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) : 0;
}

function percent(value: unknown) {
  return Number(value);
}

export function calculateFinancialSplit(input: any) {
  const gross = moneyCents(input?.valor_bruto);
  const reservePct = percent(input?.reserva_percentual ?? 30);
  const taxPct = percent(input?.aliquota_imposto ?? 15.5);
  const reserve = Math.round(gross * reservePct / 100);
  // Cada participacao incide sobre o contrato bruto, sem abatimentos anteriores.
  const operating = gross;
  const tax = Math.round(gross * taxPct / 100);
  // Ferramentas e despesas gerais pertencem ao caixa da empresa, fora do contrato.
  const tools = 0;
  const others = 0;
  const lines = (Array.isArray(input?.linhas) ? input.linhas : []).map((line: any) => ({
    ...line,
    percentual: percent(line.percentual),
    centavos: Math.round(operating * percent(line.percentual) / 100),
  }));
  const paid = lines.reduce((sum: number, line: any) => sum + line.centavos, 0);
  const pctSum = lines.reduce((sum: number, line: any) => sum + line.percentual, 0);
  return {
    bruto: gross / 100, reserva: reserve / 100, base_operacional: operating / 100,
    imposto: tax / 100, ferramentas: tools / 100, outras: others / 100,
    equipe: paid / 100, caixa_operacional: (gross - reserve - tax - paid) / 100,
    caixa_reserva: reserve / 100,
    caixa_total: (gross - tax - paid) / 100,
    percentual_equipes: pctSum, linhas: lines.map(({ centavos, ...rest }: any) => ({ ...rest, valor: centavos / 100 })),
  };
}

export function validateFinancialSplit(input: any, { forLaunch = false }: { forLaunch?: boolean } = {}) {
  const gross = Number(input?.valor_bruto);
  if (!Number.isFinite(gross) || gross <= 0 || gross > 100000000) throw new Error("Informe um valor de contrato válido.");
  for (const [field, value] of [
    ["Reserva", input?.reserva_percentual], ["Imposto", input?.aliquota_imposto],
  ]) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(field + ": informe um percentual entre 0 e 100.");
  }
  if (Number(input?.reserva_percentual) + Number(input?.aliquota_imposto) > 100.000001) {
    throw new Error("Reserva e impostos juntos nao podem ultrapassar 100% do contrato.");
  }
  if (input?.ciclo_mensal_id && input?.projeto_id) throw new Error("Selecione um ciclo ou um projeto, não ambos.");
  const lines = input?.linhas;
  if (!Array.isArray(lines) || !lines.length || lines.length > 30) throw new Error("Adicione de 1 a 30 funções à divisão.");
  const ids = new Set<string>();
  for (const line of lines) {
    if (!line || typeof line !== "object" || typeof line.id !== "string" || !/^[a-zA-Z0-9_-]{3,80}$/.test(line.id) || ids.has(line.id)) throw new Error("As funções devem ter identificadores únicos.");
    ids.add(line.id);
    if (!String(line.cargo || "").trim() || String(line.cargo).length > 100) throw new Error("Defina o cargo de cada profissional.");
    const value = Number(line.percentual);
    if (!Number.isFinite(value) || value < 0 || value > 100) throw new Error("Cada participação precisa estar entre 0% e 100%.");
    if (forLaunch && value > 0 && (!String(line.profissional || "").trim() || String(line.profissional).length > 180)) throw new Error("Informe o favorecido de cada função remunerada.");
  }
  const output = calculateFinancialSplit(input);
  if (output.percentual_equipes > 100.000001) throw new Error("A soma das participações não pode passar de 100% do contrato.");
  if (Number(input.reserva_percentual) + Number(input.aliquota_imposto) + output.percentual_equipes > 100.000001) {
    throw new Error("Reserva, impostos e profissionais ultrapassam 100% do contrato.");
  }
  if (output.caixa_total < 0) throw new Error("As participações e impostos ultrapassam o valor contratado.");
  if (forLaunch && !/^\d{4}-\d{2}-\d{2}$/.test(String(input?.data_vencimento || ""))) throw new Error("Informe a data de vencimento das despesas.");
  return output;
}
