// Server-side entitlement. A project is never persisted as a monthly cycle.
const id = (value: unknown) => String(value ?? "").trim();
export function portalDateKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return `${parts.find(p => p.type === "year")?.value}-${parts.find(p => p.type === "month")?.value}-${parts.find(p => p.type === "day")?.value}`;
}
function validDate(value: unknown) {
  const day = id(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const date = new Date(day + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : "";
}
export function portalProjectWindow(project: any, contract: any, today = portalDateKey()) {
  const start = validDate(project?.data_inicio) || validDate(contract?.data_inicio);
  if (!start || start > today) return null;
  const min = new Date(start + "T12:00:00Z");
  min.setUTCDate(min.getUTCDate() + 30);
  const expiry = [min.toISOString().slice(0, 10), validDate(project?.prazo), validDate(contract?.data_fim)].sort().at(-1) || "";
  return today <= expiry ? { start, expiry } : null;
}
export function portalScopeReference(scope: any): Record<string,string> {
  return scope?.portal_kind === "project" ? { projeto_id: id(scope.portal_project_id) } : { ciclo_mensal_id: id(scope?.id) };
}
export function portalShareAnchor(share: any) {
  return share?.project_id ? "project:" + id(share.project_id) : id(share?.cycle_id);
}
export function samePortalOwner(record: any, empresaId: string, clientId: string) {
  return Boolean(record?.id) && id(record.empresa_id) === empresaId && id(record.cliente_id) === clientId;
}
export function portalScopeRecord(record: any, scope: any) {
  if (!record?.id || id(record.empresa_id) !== id(scope?.empresa_id) || (record.cliente_id && id(record.cliente_id) !== id(scope?.cliente_id))) return false;
  return scope?.portal_kind === "project" ? id(record.projeto_id) === id(scope.portal_project_id) && !id(record.ciclo_mensal_id) : id(record.ciclo_mensal_id) === id(scope?.id);
}
export async function rawPortalTarget(entities: any, reference: string) {
  if (!reference) return null;
  if (reference.startsWith("project:")) return entities.Projeto?.get ? entities.Projeto.get(reference.slice(8)).catch(() => null) : null;
  return entities.CicloMensal.get(reference).catch(() => null);
}
export async function eligiblePortalTarget(entities: any, reference: string, empresaId: string, clientId: string, today = portalDateKey(), contracts = new Map<string, any>(), raw?: any) {
  const isProject = reference.startsWith("project:");
  const item = raw ?? await rawPortalTarget(entities, reference);
  if (!samePortalOwner(item, empresaId, clientId) || id(item.id) !== (isProject ? reference.slice(8) : reference)) return null;
  const contractId = id(item.contrato_id);
  if (!contractId) return null;
  if (!contracts.has(contractId)) contracts.set(contractId, await entities.Contrato.get(contractId));
  const contract = contracts.get(contractId);
  if (!samePortalOwner(contract, empresaId, clientId) || contract.arquivado === true) return null;
  if (!isProject) {
    if (contract.status_contrato !== "ativo" || item.status_do_ciclo === "cancelado" || (validDate(contract.data_inicio) && validDate(contract.data_inicio) > today)) return null;
    return { ...item, portal_kind: "cycle" };
  }
  if (item.arquivado === true || item.status === "cancelado" || !["ativo","encerrado"].includes(id(contract.status_contrato)) || contract.rescisao_aplicada === true || Boolean(contract.data_solicitacao_rescisao && contract.status_contrato === "encerrado")) return null;
  const productId = id(contract.produto_catalogo_id || item.produto_catalogo_id);
  const product = productId ? await entities.Catalogo.get(productId) : null;
  if (productId && (!product || id(product.empresa_id) !== empresaId)) return null;
  const recurring = product ? product.categoria_produto === "recorrente" || ["recorrencia","assinatura"].includes(id(product.tipo_contrato)) : contract.tipo_valor === "mensal";
  const oneOff = product ? ["projeto","avulso"].includes(id(product.categoria_produto)) || ["projeto","one-demand"].includes(id(product.tipo_contrato)) : contract.tipo_valor === "total";
  const window = !recurring && oneOff ? portalProjectWindow(item, contract, today) : null;
  if (!window) return null;
  return { id: reference, portal_kind: "project", portal_project_id: item.id, portal_expires_at: window.expiry,
    empresa_id: empresaId, cliente_id: clientId, contrato_id: contractId, produto_id: productId,
    nome_ciclo: item.nome_projeto, mes_referencia: window.start.slice(0, 7), prazo_do_mes: item.prazo || window.expiry,
    status_do_ciclo: item.status, responsavel_id: item.responsavel_id, arquivado: false,
    driveEntregaveisFolderId: item.driveEntregaveisFolderId || "",
    driveFolderId: item.driveFolderId || "", driveMateriaisFolderId: item.driveMateriaisFolderId || "",
    driveBrutosVideosFolderId: item.driveBrutosVideosFolderId || "" };
}
