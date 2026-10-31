import { NEXTOS_MODULES, ROLE_MAX_MODULES, type NextOSRole } from "../../base44/shared/nextos-access.ts";

export function accessProfile(user: any, role: NextOSRole = "admin", overrides: Record<string, unknown> = {}) {
  return {
    id: `access-${String(user?.id || "user")}`,
    empresa_id: "empresa-teste",
    user_id: String(user?.id || "user"),
    email_normalizado: String(user?.email || "admin@next.test").trim().toLowerCase(),
    nome: String(user?.full_name || "Usuário de teste"),
    status: "ativo",
    papel: role,
    modulos_habilitados: [...ROLE_MAX_MODULES[role]],
    categorias_responsabilidade: [],
    arquivado: false,
    ...overrides,
  };
}

export function withAccessEntities(
  entities: Record<string, any> = {},
  user: any = { id: "admin-1", email: "admin@next.test", role: "admin" },
  role: NextOSRole = "admin",
  overrides: Record<string, unknown> = {},
) {
  let profile: any = accessProfile(user, role, overrides);
  const emptyEntity = {
    list: async () => [], filter: async () => [], get: async () => null,
    create: async (data: Record<string, unknown>) => ({ id: "created", ...data }),
    update: async (id: string, data: Record<string, unknown>) => ({ id, ...data }),
    delete: async (id: string) => ({ id }),
  };
  const resources = [
    "Cliente", "Contrato", "Catalogo", "Trabalho", "CicloMensal", "Tarefa", "ApontamentoHora",
    "PecaConteudo", "Financeiro", "RegistroIA", "ConversaIA", "MensagemIA",
    "AppConfig", "ContratoDocumento", "User",
  ];
  const defaults = Object.fromEntries(resources.map((name) => [name, emptyEntity]));
  const defaultCompany = { id: "empresa-teste", nome: "Empresa Teste", status: "ativa", plano: "business", limite_usuarios: 15, arquivado: false };
  return {
    ...defaults,
    Empresa: entities.Empresa || {
      get: async (id: string) => id === String(profile.empresa_id || "") ? { ...defaultCompany, id } : null,
      filter: async (query: Record<string, unknown>) => query.is_plataforma === true ? [{ ...defaultCompany, is_plataforma: true }] : [],
      list: async () => [defaultCompany],
      update: async (id: string, patch: Record<string, unknown>) => ({ ...defaultCompany, id, ...patch }),
    },
    ...entities,
    UsuarioAcesso: {
      filter: async (query: Record<string, unknown>) => {
        const matchesUser = query.user_id !== undefined && String(query.user_id) === profile.user_id;
        const matchesEmail = query.email_normalizado !== undefined && String(query.email_normalizado) === profile.email_normalizado;
        const matchesRole = query.papel !== undefined && String(query.papel) === profile.papel;
        const matchesEmpresa = query.empresa_id !== undefined && String(query.empresa_id) === String(profile.empresa_id || "");
        return matchesUser || matchesEmail || matchesRole || matchesEmpresa ? [profile] : [];
      },
      list: async () => [profile],
      get: async (id: string) => id === profile.id ? profile : null,
      create: async (data: Record<string, unknown>) => (profile = { id: "access-created", ...data }),
      update: async (_id: string, patch: Record<string, unknown>) => (profile = { ...profile, ...patch }),
    },
    EventoSistema: entities.EventoSistema || { filter: async () => [], create: async (data: Record<string, unknown>) => ({ id: "event-1", ...data }) },
  };
}

export const ALL_TEST_MODULES = [...NEXTOS_MODULES];
