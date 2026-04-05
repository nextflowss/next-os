export const nextOsKeys = {
  all: ["next-os"] as const,

  clientes: () => [...nextOsKeys.all, "clientes"] as const,
  cliente: (id: string) => [...nextOsKeys.clientes(), id] as const,

  contratos: () => [...nextOsKeys.all, "contratos"] as const,
  contrato: (id: string) => [...nextOsKeys.contratos(), id] as const,

  ciclos: () => [...nextOsKeys.all, "ciclos"] as const,
  ciclo: (id: string) => [...nextOsKeys.ciclos(), id] as const,

  pecas: () => [...nextOsKeys.all, "pecas"] as const,
  peca: (id: string) => [...nextOsKeys.pecas(), id] as const,

  tarefas: () => [...nextOsKeys.all, "tarefas"] as const,
  tarefa: (id: string) => [...nextOsKeys.tarefas(), id] as const,

  catalogo: () => [...nextOsKeys.all, "catalogo"] as const,
  produto: (id: string) => [...nextOsKeys.catalogo(), id] as const,

  financeiro: () => [...nextOsKeys.all, "financeiro"] as const,
  financeiroRegistro: (id: string) => [...nextOsKeys.financeiro(), id] as const,

  trabalhos: () => [...nextOsKeys.all, "trabalhos"] as const,
  trabalho: (id: string) => [...nextOsKeys.trabalhos(), id] as const,
};
