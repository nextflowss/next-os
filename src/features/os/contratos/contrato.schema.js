import { z } from "zod";
import { FORTNIGHT_PAYMENT_CONDITION } from "@/services/contratos/contract-financial-schedule";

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
    tipo_valor: z.enum(["mensal", "total"], { message: "Defina se o valor é mensal ou total." }),
    forma_pagamento: z.enum(["pix", "boleto", "cartao", "dinheiro", "transferencia", "outro"], { message: "Selecione a forma de pagamento." }),
    condicoes_pagamento: z.string().trim().min(1, "Informe as condições de pagamento."),
    dia_vencimento: z.coerce.number().int().min(0).max(31, "Informe um dia entre 1 e 31.").default(0),
    numero_parcelas: z.coerce.number().int().min(0, "Informe uma quantidade válida.").default(0),
    verba_anuncio: z.coerce.number().min(0, "Informe um valor válido.").default(0),
    renovacao: z.boolean().default(false),
    regra_renovacao: z.enum(["sem_renovacao", "mediante_novo_acordo", "automatica"], { message: "Selecione a regra de renovação." }),
    duracao_minima_meses: z.coerce.number().min(0, "Informe um número válido.").default(0),
    sla_aprovacao: z.string().trim().optional().default(""),
    link_pasta_cliente: z.string().trim().optional().default(""),
    observacoes: z.string().trim().optional().default(""),
    // Campo legado preservado; o template jurídico não interpola texto livre como cláusula.
    contrato_texto_personalizado: z.string().trim().optional().default(""),
    escopo_personalizado: z.string().trim().optional().default(""),
    autorizacao_uso_portfolio: z.enum(["autorizado", "nao_autorizado", "personalizado"], { message: "Defina a autorização de portfólio." }),
    texto_personalizado_uso_portfolio: z.string().trim().optional().default(""),
    regra_propriedade_intelectual: z.enum(["licenca_uso", "cessao_apos_pagamento", "personalizado"], { message: "Defina a regra de propriedade intelectual." }),
    texto_personalizado_propriedade_intelectual: z.string().trim().optional().default(""),
}).superRefine((values, ctx) => {
    if (values.autorizacao_uso_portfolio === "personalizado" && !values.texto_personalizado_uso_portfolio) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["texto_personalizado_uso_portfolio"], message: "Informe o texto personalizado de portfólio." });
    }
    if (values.regra_propriedade_intelectual === "personalizado" && !values.texto_personalizado_propriedade_intelectual) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["texto_personalizado_propriedade_intelectual"], message: "Informe a regra personalizada de propriedade intelectual." });
    }
});
/** @returns {import("zod").input<typeof contratoFormSchema>} */
export function getContratoDefaultValues(contrato) {
    const duracao = Number(contrato?.duracao_minima_meses ?? 0);
    const dataInicio = contrato?.data_inicio ?? "";
    const dataFim = contrato?.data_fim ?? "";
    const paymentCondition = contrato?.condicoes_pagamento ?? FORTNIGHT_PAYMENT_CONDITION;
    return {
        id: contrato?.id,
        nome_contrato: contrato?.nome_contrato ?? "",
        codigo_contrato: contrato?.codigo_contrato ?? "",
        cliente_id: contrato?.cliente_id ?? "",
        produto_catalogo_id: contrato?.produto_catalogo_id ?? "",
        status_contrato: contrato?.status_contrato ?? "proposta",
        data_inicio: dataInicio,
        data_fim: dataFim,
        valor_mensal: Number(contrato?.valor_mensal ?? 0),
        tipo_valor: contrato?.tipo_valor ?? "mensal",
        forma_pagamento: contrato?.forma_pagamento ?? "pix",
        condicoes_pagamento: paymentCondition,
        dia_vencimento: Number(contrato?.dia_vencimento ?? 0),
        numero_parcelas: Number(contrato?.numero_parcelas ?? (paymentCondition === FORTNIGHT_PAYMENT_CONDITION ? 2 : 0)),
        verba_anuncio: Number(contrato?.verba_anuncio ?? 0),
        renovacao: Boolean(contrato?.renovacao ?? false),
        regra_renovacao: contrato?.regra_renovacao ?? "mediante_novo_acordo",
        duracao_minima_meses: duracao,
        sla_aprovacao: contrato?.sla_aprovacao ?? "",
        link_pasta_cliente: contrato?.link_pasta_cliente ?? "",
        observacoes: contrato?.observacoes ?? "",
        contrato_texto_personalizado: contrato?.contrato_texto_personalizado ?? "",
        escopo_personalizado: contrato?.escopo_personalizado ?? "",
        autorizacao_uso_portfolio: contrato?.autorizacao_uso_portfolio ?? "autorizado",
        texto_personalizado_uso_portfolio: contrato?.texto_personalizado_uso_portfolio ?? "",
        regra_propriedade_intelectual: contrato?.regra_propriedade_intelectual ?? "cessao_apos_pagamento",
        texto_personalizado_propriedade_intelectual: contrato?.texto_personalizado_propriedade_intelectual ?? "",
    };
}
