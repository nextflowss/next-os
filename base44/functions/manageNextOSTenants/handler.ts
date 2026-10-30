import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { PLAN_MAX_MODULES, PLAN_USER_LIMITS, normalizeEmail, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

const OPS = new Set(["list_companies", "create_company", "suspend_company", "reactivate_company", "update_company_plan"]);

class TenantError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

function text(value: unknown, max = 300) {
  return String(value ?? "").trim().slice(0, max);
}

function slugify(value: unknown) {
  return text(value, 120)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

function validEmail(value: unknown) {
  const email = normalizeEmail(value);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new TenantError(400, "E-mail do administrador inválido.", "INVALID_ADMIN_EMAIL");
  return email;
}

function requirePlatformAdmin(access: any, user: any) {
  if (!access?.allowed || normalizeRole(access?.rawProfile?.papel) !== "admin" || access?.company?.is_plataforma !== true) {
    throw new TenantError(403, "Acesso restrito à administração da plataforma.", "PLATFORM_ADMIN_REQUIRED");
  }
  if (String(user?.role || "").toLowerCase() !== "admin") {
    throw new TenantError(403, "A criação de novas empresas exige o administrador principal da plataforma.", "NATIVE_ADMIN_REQUIRED");
  }
}

async function nativeUserByEmail(entities: any, email: string) {
  const users = await entities.User.list("-created_date", 500).catch(() => []);
  return (Array.isArray(users) ? users : []).find((item: any) => normalizeEmail(item?.email) === email) || null;
}

function cleanCatalogRecord(item: any, empresaId: string) {
  const blocked = new Set(["id", "created_date", "updated_date", "created_by", "created_by_id", "is_sample", "arquivado_em", "arquivado_por", "motivo_arquivamento"]);
  return Object.fromEntries(Object.entries({ ...item, empresa_id: empresaId, arquivado: false })
    .filter(([key, value]) => !blocked.has(key) && value !== undefined));
}

async function uniqueSlug(entities: any, requested: string) {
  const base = slugify(requested) || `empresa-${Date.now()}`;
  for (let index = 0; index < 100; index += 1) {
    const candidate = index === 0 ? base : `${base}-${index + 1}`;
    const rows = await entities.Empresa.filter({ slug: candidate }, "-created_date", 2);
    if (!Array.isArray(rows) || rows.length === 0) return candidate;
  }
  throw new TenantError(409, "Não foi possível gerar um identificador único para a empresa.", "COMPANY_SLUG_CONFLICT");
}

export async function handleRequest(request: Request) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new TenantError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await request.json().catch(() => ({}));
    const operation = text(body?.operation, 80);
    if (!OPS.has(operation)) throw new TenantError(400, "Operação inválida.", "INVALID_OPERATION");
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false, empresaId: text(body?.empresaId, 120) });
    requirePlatformAdmin(access, user);
    const platformEmpresaId = String(access.rawProfile.empresa_id || "");

    if (operation === "list_companies") {
      const rows = await entities.Empresa.list("-created_date", 500);
      const companies = await Promise.all((Array.isArray(rows) ? rows : []).filter((item: any) => item.arquivado !== true).map(async (company: any) => {
        const users = await entities.UsuarioAcesso.filter({ empresa_id: String(company.id) }, "nome", 500).catch(() => []);
        return {
          id: String(company.id || ""), nome: text(company.nome), slug: text(company.slug), status: text(company.status), plano: text(company.plano),
          limite_usuarios: Number(company.limite_usuarios || 0), is_plataforma: company.is_plataforma === true,
          usuarios_ativos: (Array.isArray(users) ? users : []).filter((profile: any) => profile.arquivado !== true && profile.status === "ativo").length,
          usuarios_total: (Array.isArray(users) ? users : []).filter((profile: any) => profile.arquivado !== true).length,
          criado_em: text(company.criado_em || company.created_date, 80),
        };
      }));
      return Response.json({ companies });
    }

    const companyId = text(body?.companyId, 120);
    if (["suspend_company", "reactivate_company", "update_company_plan"].includes(operation)) {
      if (!companyId) throw new TenantError(400, "Empresa não informada.", "COMPANY_REQUIRED");
      const company = await entities.Empresa.get(companyId).catch(() => null);
      if (!company || company.arquivado === true) throw new TenantError(404, "Empresa não encontrada.", "COMPANY_NOT_FOUND");
      if (operation === "update_company_plan") {
        if (company.is_plataforma === true) throw new TenantError(409, "O workspace principal usa o plano interno da plataforma.", "PLATFORM_PLAN_PROTECTED");
        const nextPlan = text(body?.plano, 40);
        if (!["start", "business", "pro"].includes(nextPlan)) throw new TenantError(400, "Plano inválido.", "INVALID_PLAN");
        const nextLimit = PLAN_USER_LIMITS[nextPlan] ?? PLAN_USER_LIMITS.business;
        const updated = await entities.Empresa.update(companyId, { plano: nextPlan, limite_usuarios: nextLimit });
        const admins = await entities.UsuarioAcesso.filter({ empresa_id: companyId, papel: "admin" }, "-updated_date", 500).catch(() => []);
        for (const admin of Array.isArray(admins) ? admins : []) {
          if (admin?.arquivado === true || admin?.status === "revogado") continue;
          await entities.UsuarioAcesso.update(String(admin.id), { modulos_habilitados: [...(PLAN_MAX_MODULES[nextPlan] || PLAN_MAX_MODULES.business)] });
        }
        return Response.json({ company: { id: updated.id, nome: updated.nome, status: updated.status, plano: updated.plano, limite_usuarios: updated.limite_usuarios } });
      }
      if (company.is_plataforma === true) throw new TenantError(409, "A empresa principal da plataforma não pode ser suspensa.", "PLATFORM_COMPANY_PROTECTED");
      const status = operation === "suspend_company" ? "suspensa" : "ativa";
      const updated = await entities.Empresa.update(companyId, {
        status,
        suspensao_motivo: operation === "suspend_company" ? "administrativa" : "",
      });
      return Response.json({ company: { id: updated.id, nome: updated.nome, status: updated.status } });
    }

    const nome = text(body?.nome, 180);
    if (nome.length < 2) throw new TenantError(400, "Informe o nome da empresa.", "COMPANY_NAME_REQUIRED");
    const adminEmail = validEmail(body?.adminEmail);
    const adminNome = text(body?.adminNome || adminEmail, 160);
    const plano = ["start", "business", "pro"].includes(text(body?.plano, 40)) ? text(body?.plano, 40) : "business";
    const limiteUsuarios = PLAN_USER_LIMITS[plano] ?? PLAN_USER_LIMITS.business;
    const slug = await uniqueSlug(entities, body?.slug || nome);
    const existingMembership = await entities.UsuarioAcesso.filter({ email_normalizado: adminEmail }, "-created_date", 500);
    const activeMemberships = (Array.isArray(existingMembership) ? existingMembership : [])
      .filter((item: any) => item.arquivado !== true && item.status !== "revogado");
    if (activeMemberships.some((item: any) => !item.empresa_id)) {
      throw new TenantError(409, "Existe um perfil legado sem empresa para este e-mail. Corrija-o antes de criar a nova empresa.", "LEGACY_PROFILE_CONFLICT");
    }
    if (activeMemberships.length > 0) {
      throw new TenantError(409, "Este e-mail já pertence a uma empresa no Next OS. Na v1.0 cada usuário pertence a um único workspace.", "USER_ALREADY_HAS_COMPANY");
    }

    const timestamp = new Date().toISOString();
    const company = await entities.Empresa.create({
      nome, nome_fantasia: text(body?.nomeFantasia || nome, 180), slug, status: "ativa", plano,
      limite_usuarios: limiteUsuarios, email: text(body?.email || adminEmail, 254), telefone: text(body?.telefone, 80),
      is_plataforma: false, criado_em: timestamp, arquivado: false,
    });

    let profile: any = null;
    let inviteRequested = false;
    let inviteWarning = "";
    try {
      const native = await nativeUserByEmail(entities, adminEmail);
      profile = await entities.UsuarioAcesso.create({
        empresa_id: String(company.id), user_id: native ? String(native.id || "") : "", email_normalizado: adminEmail,
        nome: adminNome, status: native ? "ativo" : "convidado", papel: "admin", modulos_habilitados: [...(PLAN_MAX_MODULES[plano] || PLAN_MAX_MODULES.business)],
        categorias_responsabilidade: [], criado_por: String(user.id || ""), criado_em: timestamp,
        ativado_em: native ? timestamp : "", suspenso_em: "", revogado_em: "", ultimo_acesso_em: "", observacoes: "Administrador inicial da empresa.", arquivado: false,
      });
      if (!native) {
        await base44.users.inviteUser(adminEmail, "user");
        inviteRequested = true;
        profile = await entities.UsuarioAcesso.update(profile.id, { convite_nativo_enviado_em: timestamp });
      }

      if (body?.copiarCatalogo !== false) {
        const templates = await entities.Catalogo.filter({ empresa_id: platformEmpresaId, arquivado: false }, "ordem_exibicao_site", 200).catch(() => []);
        for (const template of Array.isArray(templates) ? templates : []) {
          await entities.Catalogo.create(cleanCatalogRecord(template, String(company.id)));
        }
      }
    } catch (error) {
      inviteWarning = "A empresa foi criada, mas a configuração inicial não foi concluída. O workspace foi suspenso automaticamente para impedir uso parcial.";
      await entities.Empresa.update(String(company.id), { status: "suspensa" }).catch(() => undefined);
      if (profile?.id) {
        await entities.UsuarioAcesso.update(String(profile.id), { status: "suspenso", suspenso_em: new Date().toISOString() }).catch(() => undefined);
      }
    }

    return Response.json({
      company: { id: String(company.id), nome: text(company.nome), slug: text(company.slug), status: text(company.status), plano: text(company.plano), limite_usuarios: Number(company.limite_usuarios || 0) },
      adminProfile: profile ? { id: String(profile.id), email: adminEmail, status: text(profile.status) } : null,
      inviteRequested,
      warnings: inviteWarning ? [inviteWarning] : [],
    });
  } catch (caught) {
    const error = caught instanceof TenantError ? caught : new TenantError(500, "Não foi possível administrar as empresas agora.", "TENANT_MANAGEMENT_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) { return handleRequest(request); }
