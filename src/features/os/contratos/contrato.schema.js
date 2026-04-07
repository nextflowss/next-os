import { z } from "zod";

const NOME_CONTRATO_ENUM = [
    "Serviços de Marketing",
    "Serviços de Comunicação e Marketing",
    "Desenvolvimento e Serviços Digitais",
    "Prestação de Serviços Digitais",
];

export const contratoFormSchema = z.object({
    id: z.string().optional(),
    nome_contrato: z.string().trim().min(1, "Selecione o nome do contrato.").refine(
        (val) => NOME_CONTRATO_ENUM.includes(val) || val.length > 0, // aceita antigos por compatibilidade
        { message: "Selecione o nome do contrato." }
    ),
    codigo_contrato: z.string().trim().min(1, "Código do contrato é obrigatório."),
    cliente_id: z.string().trim().min(1, "Selecione um cliente."),
    produto_catalogo_id: z.string().trim().min(1, "Selecione um produto."),
    status_contrato: z.enum(["ativo", "pausado", "encerrado", "proposta"]).default("proposta"),
    data_inicio: z.string().min(1, "Informe a data de início."),
    data_fim: z.string().optional().default(""),
    valor_mensal: z.coerce.number().positive("Informe um valor mensal maior que zero."),
    verba_anuncio: z.coerce.number().min(0, "Informe um valor válido.").default(0),
    renovacao: z.boolean().default(true),
    duracao_minima_meses: z.coerce.number().min(0, "Informe um número válido.").default(3),
    sla_aprovacao: z.string().trim().optional().default("SLA 24h"),
    link_pasta_cliente: z.string().trim().optional().default(""),
    observacoes: z.string().trim().optional().default(""),
});
export function getContratoDefaultValues(contrato) {
    return {
        id: contrato?.id,
        nome_contrato: contrato?.nome_contrato ?? "",
        codigo_contrato: contrato?.codigo_contrato ?? "",
        cliente_id: contrato?.cliente_id ?? "",
        produto_catalogo_id: contrato?.produto_catalogo_id ?? "",
        status_contrato: contrato?.status_contrato ?? "proposta",
        data_inicio: contrato?.data_inicio ?? new Date().toISOString().slice(0, 10),
        data_fim: contrato?.data_fim ?? "",
        valor_mensal: Number(contrato?.valor_mensal ?? 0),
        verba_anuncio: Number(contrato?.verba_anuncio ?? 0),
        renovacao: Boolean(contrato?.renovacao ?? true),
        duracao_minima_meses: Number(contrato?.duracao_minima_meses ?? 3),
        sla_aprovacao: contrato?.sla_aprovacao ?? "SLA 24h",
        link_pasta_cliente: contrato?.link_pasta_cliente ?? "",
        observacoes: contrato?.observacoes ?? "",
    };
}