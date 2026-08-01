import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import {
  NEXTOS_MODULES,
  RESPONSIBILITY_CATEGORIES,
  ROLE_MAX_MODULES,
  canPerform,
  normalizeEmail,
  normalizeRole,
  normalizeStringList,
  policyMetadata,
  publicAccessProfile,
  resolveAccessProfile,
} from "../_shared/nextos-access.ts";

const OPERATIONS = new Set([
  "resolve_current_access", "list_access_profiles", "create_access_profile",
  "update_access_profile", "suspend", "reactivate", "revoke",
  "record_native_invite",
]);

export type ManageAccessDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: ManageAccessDependencies = { createClient: createClientFromRequest };

class SafeAccessError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function responseError(error: SafeAccessError) {
  return Response.json({ error: error.message, code: error.code }, { status: error.status });
}

function safeName(value: unknown) {
  const name = String(value || "").trim();
  if (!name || name.length > 160) throw new SafeAccessError(400, "Nome inválido.", "INVALID_NAME");
  return name;
}

function safeNotes(value: unknown) {
  return String(value || "").trim().slice(0, 2000);
}

function validateEmail(value: unknown) {
  const email = normalizeEmail(value);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new SafeAccessError(400, "E-mail inválido.", "INVALID_EMAIL");
  }
  return email;
}

async function filter(entity: any, query: Record<string, unknown>) {
  const rows = await entity.filter(query, "-updated_date", 500).catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function listProfiles(entities: any) {
  const rows = await entities.UsuarioAcesso.list("-created_date", 500).catch(() => []);
  return (Array.isArray(rows) ? rows : []).map((profile) => ({
    ...publicAccessProfile(profile),
    criado_por: String(profile.criado_por || ""),
    criado_em: String(profile.criado_em || ""),
    ativado_em: String(profile.ativado_em || ""),
    suspenso_em: String(profile.suspenso_em || ""),
    revogado_em: String(profile.revogado_em || ""),
    observacoes: String(profile.observacoes || ""),
    arquivado: profile.arquivado === true,
  }));
}

async function getProfile(entities: any, id: unknown) {
  const targetId = String(id || "").trim();
  if (!targetId) throw new SafeAccessError(400, "Perfil de acesso não informado.", "PROFILE_ID_REQUIRED");
  const profile = await entities.UsuarioAcesso.get(targetId).catch(() => null);
  if (!profile) throw new SafeAccessError(404, "Perfil de acesso não encontrado.", "PROFILE_NOT_FOUND");
  return profile;
}

async function ensureUniqueEmail(entities: any, email: string, exceptId = "") {
  const matches = (await filter(entities.UsuarioAcesso, { email_normalizado: email }))
    .filter((item: any) => item.id !== exceptId && item.arquivado !== true);
  if (matches.length > 0) throw new SafeAccessError(409, "Já existe uma autorização para este e-mail.", "EMAIL_ALREADY_AUTHORIZED");
}

function normalizedModules(roleValue: unknown, values: unknown) {
  const role = normalizeRole(roleValue);
  if (!role) throw new SafeAccessError(400, "Papel inválido.", "INVALID_ROLE");
  const requested = normalizeStringList(values, NEXTOS_MODULES);
  const maximum = new Set(ROLE_MAX_MODULES[role]);
  if (Array.isArray(values) && requested.length !== new Set(values.map(String)).size) {
    throw new SafeAccessError(400, "Há módulo inválido ou duplicado.", "INVALID_MODULE");
  }
  if (requested.some((module) => !maximum.has(module))) {
    throw new SafeAccessError(400, "Um módulo solicitado está fora do limite do papel.", "MODULE_OUTSIDE_ROLE");
  }
  return role === "admin" ? [...ROLE_MAX_MODULES.admin] : requested;
}

function normalizedCategories(values: unknown) {
  const normalized = normalizeStringList(values, RESPONSIBILITY_CATEGORIES);
  if (Array.isArray(values) && normalized.length !== new Set(values.map(String)).size) {
    throw new SafeAccessError(400, "Há categoria inválida ou duplicada.", "INVALID_CATEGORY");
  }
  return normalized;
}

async function activeAdmins(entities: any) {
  const rows = await filter(entities.UsuarioAcesso, { papel: "admin" });
  return rows.filter((item: any) => item.status === "ativo" && item.arquivado !== true);
}

async function protectLastAdmin(entities: any, target: any, next: { papel?: string; status?: string }) {
  if (target.papel !== "admin" || target.status !== "ativo") return;
  const remainsAdmin = (next.papel ?? target.papel) === "admin" && (next.status ?? target.status) === "ativo";
  if (remainsAdmin) return;
  const admins = await activeAdmins(entities);
  if (admins.filter((item: any) => item.id !== target.id).length === 0) {
    throw new SafeAccessError(409, "O último administrador ativo não pode ser removido, suspenso ou rebaixado.", "LAST_ACTIVE_ADMIN");
  }
}

async function appendAccessEvent(entities: any, input: {
  action: string; targetId: string; actorId: string; command: string; result?: string;
  role?: string; modules?: string[]; code?: string;
}, now: () => Date) {
  const timestamp = now().toISOString();
  const snapshot = JSON.stringify({
    papel: input.role || "", modulos: input.modules || [], operacao: input.command,
    ator: input.actorId, resultado: input.result || "sucesso", codigo: input.code || "", timestamp,
  });
  return entities.EventoSistema.create({
    entidade: "UsuarioAcesso", registro_id: input.targetId || input.actorId,
    acao: input.action, dados_anteriores: "{}", dados_posteriores: snapshot,
    usuario_id: input.actorId, origem: "funcao_backend", comando: input.command,
    correlation_id: crypto.randomUUID(), status_processamento: "nao_aplicavel",
    processado_pelo_agente: false, data_evento: timestamp,
  });
}

function requireAdmin(access: any) {
  if (!access?.allowed || !canPerform(access.rawProfile, "manage_users", "UsuarioAcesso")) {
    throw new SafeAccessError(403, "Acesso negado.", "FORBIDDEN");
  }
}

export async function handleRequest(req: Request, deps: ManageAccessDependencies = defaultDependencies) {
  const base44 = deps.createClient(req);
  const now = deps.now || (() => new Date());
  let user: any = null;
  try {
    user = await base44.auth.me();
    if (!user) throw new SafeAccessError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await req.json().catch(() => null);
    const operation = String(body?.operation || "");
    if (!OPERATIONS.has(operation)) throw new SafeAccessError(400, "Operação não permitida.", "OPERATION_NOT_ALLOWED");
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { now, allowBootstrap: true, touchLastAccess: true });

    if (operation === "resolve_current_access") {
      return Response.json({
        allowed: access.allowed, reason: access.reason, accessProfile: access.profile,
        policy: policyMetadata(), nativeAdmin: String(user.role || "").toLowerCase() === "admin",
        nativeInviteSupported: true, nativeInviteRequiresNativeAdmin: true,
        nativeResendSupported: false, nativeRemovalSupported: false,
      });
    }

    requireAdmin(access);
    if (operation === "list_access_profiles") {
      return Response.json({ profiles: await listProfiles(entities), policy: policyMetadata() });
    }

    if (operation === "create_access_profile") {
      const email = validateEmail(body?.email);
      await ensureUniqueEmail(entities, email);
      const role = normalizeRole(body?.papel);
      if (!role) throw new SafeAccessError(400, "Papel inválido.", "INVALID_ROLE");
      const timestamp = now().toISOString();
      const created = await entities.UsuarioAcesso.create({
        user_id: "", email_normalizado: email, nome: safeName(body?.nome || email),
        status: "convidado", papel: role, modulos_habilitados: normalizedModules(role, body?.modulos_habilitados),
        categorias_responsabilidade: normalizedCategories(body?.categorias_responsabilidade),
        criado_por: String(user.id), criado_em: timestamp, ativado_em: "", suspenso_em: "",
        revogado_em: "", ultimo_acesso_em: "", observacoes: safeNotes(body?.observacoes), arquivado: false,
      });
      await appendAccessEvent(entities, { action: "access_profile_created", targetId: created.id, actorId: String(user.id), command: operation, role, modules: created.modulos_habilitados }, now);
      return Response.json({ profile: publicAccessProfile(created), nativeInvitePending: true });
    }

    const target = await getProfile(entities, body?.id);
    if (operation === "record_native_invite") {
      if (String(user.role || "").toLowerCase() !== "admin") {
        throw new SafeAccessError(403, "Somente um administrador nativo pode registrar convite Base44.", "NATIVE_ADMIN_REQUIRED");
      }
      if (target.convite_nativo_enviado_em) {
        throw new SafeAccessError(409, "O convite nativo já foi registrado para este perfil.", "INVITE_ALREADY_RECORDED");
      }
      const updated = await entities.UsuarioAcesso.update(target.id, { convite_nativo_enviado_em: now().toISOString() });
      await appendAccessEvent(entities, { action: "user_invited", targetId: target.id, actorId: String(user.id), command: operation, role: target.papel, modules: target.modulos_habilitados }, now);
      return Response.json({ recorded: true, profile: publicAccessProfile(updated) });
    }
    let patch: Record<string, unknown> = {};
    let eventAction = "access_profile_updated";
    if (operation === "update_access_profile") {
      const role = normalizeRole(body?.papel ?? target.papel);
      if (!role) throw new SafeAccessError(400, "Papel inválido.", "INVALID_ROLE");
      await protectLastAdmin(entities, target, { papel: role });
      patch = {
        nome: safeName(body?.nome ?? target.nome), papel: role,
        modulos_habilitados: normalizedModules(role, body?.modulos_habilitados ?? target.modulos_habilitados),
        categorias_responsabilidade: normalizedCategories(body?.categorias_responsabilidade ?? target.categorias_responsabilidade),
        observacoes: safeNotes(body?.observacoes ?? target.observacoes),
      };
    } else if (operation === "suspend") {
      await protectLastAdmin(entities, target, { status: "suspenso" });
      patch = { status: "suspenso", suspenso_em: now().toISOString() };
      eventAction = "user_access_suspended";
    } else if (operation === "reactivate") {
      patch = { status: "ativo", suspenso_em: "", revogado_em: "", arquivado: false };
      eventAction = "user_access_reactivated";
    } else if (operation === "revoke") {
      await protectLastAdmin(entities, target, { status: "revogado" });
      patch = { status: "revogado", revogado_em: now().toISOString() };
      eventAction = "user_access_revoked";
    }
    const updated = await entities.UsuarioAcesso.update(target.id, patch);
    await appendAccessEvent(entities, { action: eventAction, targetId: updated.id, actorId: String(user.id), command: operation, role: updated.papel, modules: updated.modulos_habilitados }, now);
    return Response.json({ profile: publicAccessProfile(updated) });
  } catch (caught) {
    const error = caught instanceof SafeAccessError
      ? caught
      : new SafeAccessError(500, "Não foi possível administrar os acessos.", "ACCESS_MANAGEMENT_FAILED");
    if (error.status === 403 && user?.id) {
      const entities = base44.asServiceRole?.entities;
      await appendAccessEvent(entities, { action: "permission_denied", targetId: String(user.id), actorId: String(user.id), command: "manageNextOSAccess", result: "negado", code: error.code }, now).catch(() => undefined);
    }
    if (deps.log) deps.log({ function: "manageNextOSAccess", status: error.status, code: error.code });
    return responseError(error);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
