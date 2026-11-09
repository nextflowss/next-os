import { z } from "zod";
import { categoryToContractType, formatDeliverablesSummary, normalizeDeliverables, normalizeServices } from "./catalogo.options";

const deliverableSchema = z.object({
  tipo: z.string().trim().min(1, "Selecione o tipo."),
  nome: z.string().trim().min(1, "Informe o nome do entregável."),
  quantidade: z.coerce.number().int().min(1, "Informe ao menos 1."),
  duracao_max_segundos: z.coerce.number().min(0).default(0),
  controle: z.enum(["lote", "individual"]).default("lote"),
});

export const catalogoFormSchema = z.object({
  id: z.string().optional(),
  nome_produto: z.string().trim().min(1, "Informe o nome do produto."),
  categoria_produto: z.enum(["recorrente", "avulso", "projeto"]).default("recorrente"),
  preco: z.coerce.number().min(0, "Informe um preço válido.").default(0),
  custo_interno: z.coerce.number().min(0, "Informe um custo válido.").default(0),
  preco_tipo: z.enum(["fixo", "a_partir", "sob_consulta"]).default("fixo"),
  ideal_para: z.string().trim().optional().default(""),
  resumo_comercial: z.string().trim().optional().default(""),
  entregaveis: z.array(deliverableSchema).default([]),
  servicos_incluidos: z.array(z.string()).default([]),
  recursos_projeto: z.array(z.string()).default([]),
  tarefas_padrao: z.string().trim().optional().default(""),
  minimo_meses: z.coerce.number().int().min(0).default(0),
  ajustes: z.string().trim().optional().default(""),
  aprovacao: z.string().trim().optional().default(""),
  nao_inclui: z.string().trim().optional().default(""),
  imagem_capa_site: z.string().trim().optional().default(""),
  ordem_exibicao_site: z.coerce.number().min(0).default(0),
  visivel_no_site: z.boolean().default(false),
  destaque_site: z.boolean().default(false),
  status: z.enum(["ativo", "inativo", "interno", "rascunho"]).default("ativo"),
});

export function getCatalogoDefaultValues(item) {
  const category = item?.categoria_produto
    || (item?.tipo_contrato === "recorrencia" || item?.tipo_contrato === "assinatura" ? "recorrente" : item?.tipo_contrato === "projeto" ? "projeto" : "avulso");
  return {
    id: item?.id,
    nome_produto: item?.nome_produto ?? "",
    categoria_produto: category || "recorrente",
    preco: Number(item?.preco ?? 0),
    custo_interno: Number(item?.custo_interno ?? 0),
    preco_tipo: item?.preco_tipo || (String(item?.faixa_preco_publica || "").toLowerCase().includes("a partir") ? "a_partir" : Number(item?.preco || 0) > 0 ? "fixo" : "sob_consulta"),
    ideal_para: item?.ideal_para ?? "",
    resumo_comercial: item?.resumo_comercial ?? "",
    entregaveis: normalizeDeliverables(item),
    servicos_incluidos: normalizeServices(item),
    recursos_projeto: Array.isArray(item?.recursos_projeto) ? item.recursos_projeto.filter(Boolean) : [],
    tarefas_padrao: item?.tarefas_padrao ?? "",
    minimo_meses: Number(item?.minimo_meses ?? 0),
    ajustes: item?.ajustes ?? "",
    aprovacao: item?.aprovacao ?? "",
    nao_inclui: item?.nao_inclui ?? "",
    imagem_capa_site: item?.imagem_capa_site ?? "",
    ordem_exibicao_site: Number(item?.ordem_exibicao_site ?? 0),
    visivel_no_site: Boolean(item?.visivel_no_site ?? false),
    destaque_site: Boolean(item?.destaque_site ?? false),
    status: item?.status ?? "ativo",
  };
}

function slugify(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function toCatalogPayload(values) {
  const category = values.categoria_produto;
  const deliverables = values.entregaveis || [];
  const services = values.servicos_incluidos || [];
  const deliverySummary = formatDeliverablesSummary({ entregaveis: deliverables });
  const priceLabel = values.preco_tipo === "sob_consulta"
    ? "Sob consulta"
    : `${values.preco_tipo === "a_partir" ? "A partir de " : ""}R$ ${Number(values.preco || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

  return {
    ...values,
    tipo_item: "servico",
    slug: slugify(values.nome_produto),
    linha: category === "recorrente" ? "Recorrência" : category === "projeto" ? "Projeto" : "One-Demand",
    tipo_contrato: categoryToContractType(category),
    preco_publico_resumo: priceLabel,
    faixa_preco_publica: priceLabel,
    entrega_padrao: deliverySummary,
    inclui: services.join("; "),
    // Compatibilidade com consumidores legados. Não geram mais entregáveis.
    qtd_videos: 0,
    qtd_artes_ia: 0,
    qtd_cards: 0,
    qtd_stories: 0,
    qtd_pecas_extras: 0,
    duracao_max_segundos: 0,
    inclui_story_sazonal: false,
    tem_trafego: services.includes("gestao_trafego_meta"),
    tem_relatorio: services.some((service) => service.startsWith("relatorio_")),
    tem_check_semanal: services.includes("reuniao_semanal"),
    inclui_consultoria: services.includes("consultoria_marketing"),
    tarefas_padrao: category === "projeto" || category === "avulso" ? (values.tarefas_padrao || "") : "",
  };
}
