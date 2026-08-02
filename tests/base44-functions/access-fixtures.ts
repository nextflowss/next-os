import { NEXTOS_MODULES, ROLE_MAX_MODULES, type NextOSRole } from "../../base44/functions/_shared/nextos-access.ts";

export function accessProfile(user: any, role: NextOSRole = "admin", overrides: Record<string, unknown> = {}) {
  return {
    id: `access-${String(user?.id || "user")}`,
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
    "Cliente", "Contrato", "Catalogo", "Trabalho", "CicloMensal", "Tarefa",
    "PecaConteudo", "Financeiro", "RegistroIA", "ConversaIA", "MensagemIA",
    "AppConfig", "ContratoDocumento", "User",
  ];
  const defaults = Object.fromEntries(resources.map((name) => [name, emptyEntity]));
  return {
    ...defaults,
    ...entities,
    UsuarioAcesso: {
      filter: async (query: Record<string, unknown>) => {
        const matchesUser = query.user_id !== undefined && String(query.user_id) === profile.user_id;
        const matchesEmail = query.email_normalizado !== undefined && String(query.email_normalizado) === profile.email_normalizado;
        const matchesRole = query.papel !== undefined && String(query.papel) === profile.papel;
        return matchesUser || matchesEmail || matchesRole ? [profile] : [];
      },
      list: async () => [profile],
      get: async (id: string) => id === profile.id ? profile : null,
      create: async (data: Record<string, unknown>) => (profile = { id: "access-created", ...data }),
      update: async (_id: string, patch: Record<string, unknown>) => (profile = { ...profile, ...patch }),
    },
    EventoSistema: entities.EventoSistema || { create: async (data: Record<string, unknown>) => ({ id: "event-1", ...data }) },
  };
}

export const ALL_TEST_MODULES = [...NEXTOS_MODULES];
