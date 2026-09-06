import { z } from "zod";

// Fluxo visual simplificado. Os valores legados continuam aceitos pelo schema
// para preservar registros antigos e permitir migração gradual sem quebra.
export const PECA_STATUS_OPTIONS = [
    { value: "producao", label: "Produção" },
    { value: "aguardando_aprovacao", label: "Aguardando cliente" },
    { value: "aprovado", label: "Aprovado" },
    { value: "publicado", label: "Publicado" },
    { value: "cancelado", label: "Cancelado" },
];

export const PECA_STATUS_VALUES = /** @type {[
    "briefing",
    "roteiro",
    "producao",
    "revisao_interna",
    "aguardando_aprovacao",
    "aprovado",
    "publicado",
    "cancelado",
]} */ ([
    "briefing",
    "roteiro",
    "producao",
    "revisao_interna",
    "aguardando_aprovacao",
    "aprovado",
    "publicado",
    "cancelado",
]);

const LEGACY_PECA_STATUS_MAP = {
    briefing: "producao",
    roteiro: "producao",
    revisao: "producao",
    revisao_interna: "producao",
    aprovacao: "aguardando_aprovacao",
    concluida: "aprovado",
};

export function normalizePecaStatus(status) {
    if (!status) return "producao";
    return LEGACY_PECA_STATUS_MAP[status] ?? status;
}

export function normalizePecaStatusRecord(peca) {
    if (!peca) return peca;
    const status = normalizePecaStatus(peca.status_da_peca);
    if (status === peca.status_da_peca) return peca;
    return { ...peca, status_da_peca: status };
}

export const pecaFormSchema = z.object({
    id: z.string().optional(),
    nome_peca: z.string().trim().min(1, "Informe o nome do entregável."),
    tema_titulo: z.string().trim().optional().default(""),
    ciclo_mensal_id: z.string().trim().optional().default(""),
    projeto_id: z.string().trim().optional().default(""),
    cliente_id: z.string().trim().min(1, "Selecione o cliente."),
    canal: z
        .enum(["Instagram", "TikTok", "YouTube", "Facebook", "LinkedIn", "Reels", "Stories", "Feed", "Outro"])
        .default("Instagram"),
    tipo_de_peca: z
        .enum(["video_curto", "reels", "storytelling", "criativo_campanha", "video_institucional", "carrossel", "arte_estatica", "stories", "capa", "thumbnail", "foto", "outro"])
        .default("reels"),
    status_da_peca: z
        .enum(PECA_STATUS_VALUES)
        .default("producao"),
    prazo: z.string().trim().min(1, "Informe o prazo."),
    data_publicacao_prevista: z.string().trim().optional().default(""),
    ordem_da_peca: z.coerce.number().min(0, "Informe uma ordem válida.").default(0),
    responsavel_id: z.string().trim().min(1, "Selecione o responsável."),
    produto: z.string().trim().optional().default(""),
    controle_entregavel: z.enum(["lote", "individual"]).default("individual"),
    quantidade_total: z.coerce.number().int().min(1, "Informe ao menos 1 item.").default(1),
    quantidade_concluida: z.coerce.number().int().min(0, "Informe uma quantidade válida.").default(0),
    link_brutos: z.string().trim().optional().default(""),
    link_do_arquivo: z.string().trim().optional().default(""),
    legenda_pronta: z.string().trim().optional().default(""),
    publicado: z.boolean().default(false),
}).superRefine((value, ctx) => {
    if (value.quantidade_concluida > value.quantidade_total) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["quantidade_concluida"], message: "A quantidade concluída não pode superar o total." });
    }
    if (!value.ciclo_mensal_id && !value.projeto_id) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["ciclo_mensal_id"], message: "Selecione um ciclo ou projeto." });
    }
});

/** @returns {import("zod").input<typeof pecaFormSchema>} */
export function getPecaDefaultValues(peca) {
    return {
        id: peca?.id,
        nome_peca: peca?.nome_peca ?? "",
        tema_titulo: peca?.tema_titulo ?? "",
        ciclo_mensal_id: peca?.ciclo_mensal_id ?? "",
        projeto_id: peca?.projeto_id ?? "",
        cliente_id: peca?.cliente_id ?? "",
        canal: peca?.canal ?? "Instagram",
        tipo_de_peca: peca?.tipo_de_peca ?? "reels",
        status_da_peca: normalizePecaStatus(peca?.status_da_peca),
        prazo: peca?.prazo ?? "",
        data_publicacao_prevista: peca?.data_publicacao_prevista ?? "",
        ordem_da_peca: Number(peca?.ordem_da_peca ?? 0),
        responsavel_id: peca?.responsavel_id ?? "",
        produto: peca?.produto ?? "",
        controle_entregavel: peca?.controle_entregavel ?? (Number(peca?.quantidade_total || 1) > 1 ? "lote" : "individual"),
        quantidade_total: Math.max(1, Number(peca?.quantidade_total ?? 1)),
        quantidade_concluida: Math.max(0, Number(peca?.quantidade_concluida ?? 0)),
        link_brutos: peca?.link_brutos ?? "",
        link_do_arquivo: peca?.link_do_arquivo ?? "",
        legenda_pronta: peca?.legenda_pronta ?? "",
        publicado: normalizePecaStatus(peca?.status_da_peca) === "publicado",
    };
}
