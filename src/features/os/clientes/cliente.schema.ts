import { z } from "zod";
import type { Cliente } from "@/types/next-os";

export const clienteFormSchema = z.object({
  id: z.string().optional(),
  nome: z.string().trim().min(1, "Informe o nome."),
  email: z.string().trim().optional().default(""),
  telefone_whatsapp: z.string().trim().optional().default(""),
  instagram: z.string().trim().optional().default(""),
  site: z.string().trim().optional().default(""),
  cidade: z.string().trim().optional().default(""),
  responsavel_interno: z.string().trim().optional().default(""),
  origem_detalhada: z.string().trim().optional().default(""),
  origem: z.string().trim().optional().default("cadastro_manual"),
  faturamento_mensal: z.string().trim().optional().default(""),
  investe_em_marketing: z.string().trim().optional().default(""),
  status: z.enum(["lead", "ativo", "pausado", "encerrado"]).default("lead"),
  observacoes: z.string().trim().optional().default(""),
  duplicidade_sinalizada: z.boolean().default(false),
});

export type ClienteFormValues = z.infer<typeof clienteFormSchema>;

export function getClienteDefaultValues(cliente?: Partial<Cliente> | null): ClienteFormValues {
  return {
    id: cliente?.id,
    nome: cliente?.nome ?? "",
    email: cliente?.email ?? "",
    telefone_whatsapp: cliente?.telefone_whatsapp ?? "",
    instagram: cliente?.instagram ?? "",
    site: cliente?.site ?? "",
    cidade: cliente?.cidade ?? "",
    responsavel_interno: cliente?.responsavel_interno ?? "",
    origem_detalhada: cliente?.origem_detalhada ?? "",
    origem: cliente?.origem ?? "cadastro_manual",
    faturamento_mensal: cliente?.faturamento_mensal ?? "",
    investe_em_marketing: cliente?.investe_em_marketing ?? "",
    status: cliente?.status ?? "lead",
    observacoes: cliente?.observacoes ?? "",
    duplicidade_sinalizada: Boolean(cliente?.duplicidade_sinalizada ?? false),
  };
}
