import { z } from "zod";
export const clienteFormSchema = z
    .object({
    id: z.string().optional(),
    tipo_pessoa: z.enum(["pf", "pj"]).default("pf"),
    nome: z.string().trim().min(1, "Informe o nome."),
    razao_social: z.string().trim().optional().default(""),
    nome_fantasia: z.string().trim().optional().default(""),
    representante_legal_nome: z.string().trim().optional().default(""),
    cpf: z.string().trim().optional().default(""),
    cnpj: z.string().trim().optional().default(""),
    cep: z.string().trim().optional().default(""),
    rua: z.string().trim().optional().default(""),
    numero: z.string().trim().optional().default(""),
    complemento: z.string().trim().optional().default(""),
    bairro: z.string().trim().optional().default(""),
    cidade: z.string().trim().optional().default(""),
    estado: z.string().trim().optional().default(""),
    email: z.string().trim().optional().default(""),
    telefone_whatsapp: z.string().trim().optional().default(""),
    instagram: z.string().trim().optional().default(""),
    site: z.string().trim().optional().default(""),
    origem_detalhada: z.string().trim().optional().default(""),
    origem: z.string().trim().optional().default("cadastro_manual"),
    faturamento_mensal: z.string().trim().optional().default(""),
    investe_em_marketing: z.string().trim().optional().default(""),
    status: z.enum(["lead", "ativo", "pausado", "encerrado"]).default("lead"),
    observacoes: z.string().trim().optional().default(""),
    duplicidade_sinalizada: z.boolean().default(false),
})
    .superRefine((values, ctx) => {
    if (values.status !== "ativo") return;

    if (values.tipo_pessoa === "pf" && !values.cpf?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cpf"], message: "Informe o CPF para ativar o cliente." });
    }
    if (values.tipo_pessoa === "pj") {
        if (!values.razao_social?.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["razao_social"], message: "Informe a razão social para ativar o cliente." });
        }
        if (!values.cnpj?.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cnpj"], message: "Informe o CNPJ para ativar o cliente." });
        }
        if (!values.nome_fantasia?.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["nome_fantasia"], message: "Informe o nome fantasia para ativar o cliente." });
        }
    }

    const requiredAddress = [
        ["cep", "CEP"],
        ["rua", "rua"],
        ["numero", "número"],
        ["cidade", "cidade"],
        ["estado", "estado"],
    ];
    for (const [field, label] of requiredAddress) {
        if (!values[field]?.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: `Informe ${label} para ativar o cliente.` });
        }
    }

    if (!values.telefone_whatsapp?.trim() && !values.email?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["telefone_whatsapp"], message: "Informe telefone/WhatsApp ou e-mail para ativar o cliente." });
    }
});
/** @returns {import("zod").input<typeof clienteFormSchema>} */
export function getClienteDefaultValues(cliente) {
    return {
        id: cliente?.id,
        tipo_pessoa: cliente?.tipo_pessoa ?? "pf",
        nome: cliente?.nome ?? "",
        razao_social: cliente?.razao_social ?? "",
        nome_fantasia: cliente?.nome_fantasia ?? "",
        representante_legal_nome: cliente?.representante_legal_nome ?? "",
        cpf: cliente?.cpf ?? "",
        cnpj: cliente?.cnpj ?? "",
        cep: cliente?.cep ?? "",
        rua: cliente?.rua ?? "",
        numero: cliente?.numero ?? "",
        complemento: cliente?.complemento ?? "",
        bairro: cliente?.bairro ?? "",
        cidade: cliente?.cidade ?? "",
        estado: cliente?.estado ?? "",
        email: cliente?.email ?? "",
        telefone_whatsapp: cliente?.telefone_whatsapp ?? "",
        instagram: cliente?.instagram ?? "",
        site: cliente?.site ?? "",
        origem_detalhada: cliente?.origem_detalhada ?? "",
        origem: cliente?.origem ?? "cadastro_manual",
        faturamento_mensal: cliente?.faturamento_mensal ?? "",
        investe_em_marketing: cliente?.investe_em_marketing ?? "",
        status: cliente?.status ?? "lead",
        observacoes: cliente?.observacoes ?? "",
        duplicidade_sinalizada: Boolean(cliente?.duplicidade_sinalizada ?? false),
    };
}
