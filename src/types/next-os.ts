export interface Base44Record {
  id: string;
  created_date?: string;
  updated_date?: string;
}

export type ClienteStatus = "lead" | "ativo" | "pausado" | "encerrado";
export type ContratoStatus = "ativo" | "pausado" | "encerrado" | "proposta";
export type CicloStatus = "planejamento" | "em_andamento" | "revisao" | "aprovacao" | "concluido" | "atrasado";
export type CicloSaude = "otimo" | "bom" | "atencao" | "critico";
export type PecaCanal = "Instagram" | "TikTok" | "YouTube" | "Facebook" | "LinkedIn" | "Reels" | "Stories" | "Feed" | "Outro";
export type PecaStatus = "briefing" | "roteiro" | "producao" | "revisao_interna" | "aguardando_aprovacao" | "aprovado" | "publicado" | "cancelado";
export type TipoPeca = "video_curto" | "reels" | "carrossel" | "arte_estatica" | "stories" | "capa" | "thumbnail" | "outro";
export type TarefaPrioridade = "baixa" | "normal" | "alta" | "urgente";
export type TarefaStatus = "pendente" | "em_andamento" | "revisao" | "concluida" | "cancelada";
export type TarefaTipo = "onboarding" | "planejamento" | "roteiro" | "gravacao" | "edicao" | "revisao" | "aprovacao" | "publicacao" | "outro";
export type CatalogoStatus = "ativo" | "inativo" | "rascunho";
export type SaudeFinanceira = "em_dia" | "atencao" | "atrasado" | "inadimplente";
export type StatusPagamento = "pendente" | "pago" | "atrasado" | "cancelado";
export type TipoPessoa = "pf" | "pj";

export interface Cliente extends Base44Record {
  tipo_pessoa?: TipoPessoa;
  nome: string;
  razao_social?: string;
  nome_fantasia?: string;
  cpf?: string;
  cnpj?: string;
  cep?: string;
  rua?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  email?: string;
  telefone_whatsapp?: string;
  instagram?: string;
  site?: string;
  faturamento_mensal?:
    | "Até R$10.000"
    | "Entre R$10.000 a R$50.000"
    | "Entre R$50.000 a R$100.000"
    | "Entre R$100.000 a R$500.000"
    | "Acima de R$500.000";
  investe_em_marketing?:
    | "Ainda não"
    | "Sim, de R$500 a R$2.000 / mês"
    | "Sim, de R$2.000 a R$5.000 / mês"
    | "Sim, de R$5.000 a R$10.000 / mês"
    | "Sim, acima de R$10.000 / mês";
  responsavel_interno?: string;
  status?: ClienteStatus;
  origem?: string;
  origem_detalhada?: string;
  observacoes?: string;
  duplicidade_sinalizada?: boolean;
}

export interface Contrato extends Base44Record {
  codigo_contrato?: string;
  nome_contrato: string;
  cliente_id: string;
  produto_catalogo_id?: string;
  status_contrato?: ContratoStatus;
  data_inicio?: string;
  data_fim?: string;
  valor_mensal?: number;
  verba_anuncio?: number;
  renovacao?: boolean;
  duracao_minima_meses?: number;
  sla_aprovacao?: string;
  link_pasta_cliente?: string;
  observacoes?: string;
}

export interface CicloMensal extends Base44Record {
  nome_ciclo: string;
  cliente_id: string;
  contrato_id?: string;
  produto_id?: string;
  mes_referencia?: string;
  prazo_do_mes?: string;
  status_do_ciclo?: CicloStatus;
  saude_do_ciclo?: CicloSaude;
  percentual_do_ciclo?: number;
  total_tarefas?: number;
  tarefas_concluidas?: number;
  pasta_drive?: string;
  observacoes_pendencias?: string;
}

export interface PecaConteudo extends Base44Record {
  nome_peca: string;
  canal?: PecaCanal;
  ciclo_mensal_id?: string;
  cliente_id?: string;
  legenda_pronta?: string;
  link_do_arquivo?: string;
  ordem_da_peca?: number;
  prazo?: string;
  produto?: string;
  publicado?: boolean;
  responsavel?: string;
  status_da_peca?: PecaStatus;
  tema_titulo?: string;
  tipo_de_peca?: TipoPeca;
}

export interface Tarefa extends Base44Record {
  titulo: string;
  ciclo_mensal_id?: string;
  cliente_id?: string;
  concluida?: boolean;
  link_arquivo?: string;
  ordem?: number;
  prazo?: string;
  prioridade?: TarefaPrioridade;
  produto?: string;
  responsavel?: string;
  status?: TarefaStatus;
  tipo?: TarefaTipo;
  checklist?: string;
}

export interface Catalogo extends Base44Record {
  nome_produto: string;
  slug?: string;
  linha?: string;
  tipo_contrato?: string;
  preco?: number;
  preco_publico_resumo?: string;
  faixa_preco_publica?: string;
  entrega_padrao?: string;
  inclui?: string;
  nao_inclui?: string;
  ajustes?: string;
  aprovacao?: string;
  garantia?: string;
  tem_trafego?: boolean;
  tem_relatorio?: boolean;
  tem_check_semanal?: boolean;
  minimo_meses?: number;
  qtd_videos?: number;
  qtd_artes_ia?: number;
  duracao_max_segundos?: number;
  relatorio_tipo?: string;
  resumo_comercial?: string;
  beneficios_comerciais?: string;
  destaque_site?: boolean;
  visivel_no_site?: boolean;
  ordem_exibicao_site?: number;
  imagem_capa_site?: string;
  status?: CatalogoStatus;
  ultima_revisao?: string;
}

export interface Trabalho extends Base44Record {
  cliente_id?: string;
  nome_do_trabalho: string;
  slug?: string;
  categoria?: string;
  resumo?: string;
  desafio?: string;
  solucao?: string;
  servicos_prestados?: string;
  materiais_produzidos?: string;
  resultados?: string;
  capa?: string;
  galeria?: string;
  destaque_home?: boolean;
  visivel_no_site?: boolean;
  ordem_exibicao?: number;
}

export interface Financeiro extends Base44Record {
  registro_financeiro: string;
  ciclo_mensal_id?: string;
  cliente_id: string;
  contrato_id?: string;
  data_pagamento?: string;
  data_vencimento?: string;
  dias_para_vencer?: number;
  observacoes?: string;
  plano?: string;
  renovacao?: boolean;
  saude_financeira?: SaudeFinanceira;
  status_pagamento?: StatusPagamento;
  total_previsto?: number;
  valor_mensal?: number;
  verba_anuncio?: number;
}

export type EntityPayload<T extends Base44Record> = Partial<Omit<T, keyof Base44Record>>;
