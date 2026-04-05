import { z } from "zod";
import type { Catalogo } from "@/types/next-os";

export const catalogoFormSchema = z.object({
  id: z.string().optional(),
  nome_produto: z.string().trim().min(1, "Informe o nome do produto."),
  linha: z.string().trim().optional().default(""),
  tipo_contrato: z.string().trim().optional().default(""),
  faixa_preco_publica: z.string().trim().optional().default(""),
  resumo_comercial: z.string().trim().optional().default(""),
  beneficios_comerciais: z.string().trim().optional().default(""),
  inclui: z.string().trim().optional().default(""),
  nao_inclui: z.string().trim().optional().default(""),
  entrega_padrao: z.string().trim().optional().default(""),
  ajustes: z.string().trim().optional().default(""),
  aprovacao: z.string().trim().optional().default(""),
  garantia: z.string().trim().optional().default(""),
  preco: z.coerce.number().min(0, "Informe um preço válido.").default(0),
  minimo_meses: z.coerce.number().min(0, "Informe um número válido.").default(3),
  qtd_videos: z.coerce.number().min(0, "Informe um número válido.").default(4),
  qtd_artes_ia: z.coerce.number().min(0, "Informe um número válido.").default(0),
  visivel_no_site: z.boolean().default(false),
  destaque_site: z.boolean().default(false),
  tem_trafego: z.boolean().default(false),
  tem_relatorio: z.boolean().default(false),
  tem_check_semanal: z.boolean().default(false),
  status: z.enum(["ativo", "inativo", "rascunho"]).default("ativo"),
});

export type CatalogoFormValues = z.infer<typeof catalogoFormSchema>;

export function getCatalogoDefaultValues(item?: Partial<Catalogo> | null): CatalogoFormValues {
  return {
    id: item?.id,
    nome_produto: item?.nome_produto ?? "",
    linha: item?.linha ?? "",
    tipo_contrato: item?.tipo_contrato ?? "",
    faixa_preco_publica: item?.faixa_preco_publica ?? "",
    resumo_comercial: item?.resumo_comercial ?? "",
    beneficios_comerciais: item?.beneficios_comerciais ?? "",
    inclui: item?.inclui ?? "",
    nao_inclui: item?.nao_inclui ?? "",
    entrega_padrao: item?.entrega_padrao ?? "",
    ajustes: item?.ajustes ?? "",
    aprovacao: item?.aprovacao ?? "",
    garantia: item?.garantia ?? "",
    preco: Number(item?.preco ?? 0),
    minimo_meses: Number(item?.minimo_meses ?? 3),
    qtd_videos: Number(item?.qtd_videos ?? 4),
    qtd_artes_ia: Number(item?.qtd_artes_ia ?? 0),
    visivel_no_site: Boolean(item?.visivel_no_site ?? false),
    destaque_site: Boolean(item?.destaque_site ?? false),
    tem_trafego: Boolean(item?.tem_trafego ?? false),
    tem_relatorio: Boolean(item?.tem_relatorio ?? false),
    tem_check_semanal: Boolean(item?.tem_check_semanal ?? false),
    status: item?.status ?? "ativo",
  };
}
