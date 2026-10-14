import handleDriveRequest from "./handler.ts";
import handleInitializeCycleTasksRequest from "./compat/initializeCycleTasks.ts";
import handleManageContractDocumentRequest from "./compat/manageContractDocument.ts";
import handleManageNextOSAccessRequest from "./compat/manageNextOSAccess.ts";
import handleNextOSAuthorizedDataRequest from "./compat/nextosAuthorizedData.ts";
import handleCurrentAuthorizedDataRead from "../../shared/function-handlers/nextosAuthorizedData.ts";
import handleCurrentAccessRead from "../../shared/function-handlers/manageNextOSAccess.ts";
import handleNextosAIRequest from "./compat/nextosAI.ts";
import handleSyncInstagramPortfolioRequest from "./compat/syncInstagramPortfolio.ts";

type RequestHandler = (request: Request) => Promise<Response>;

export type CompatibilityRouteHandlers = {
  createClientDriveFolder: RequestHandler;
  manageContractDocument: RequestHandler;
  manageNextOSAccess: RequestHandler;
  nextosAuthorizedData: RequestHandler;
  nextosAI: RequestHandler;
  syncInstagramPortfolio: RequestHandler;
  initializeCycleTasks?: RequestHandler;
};

const defaultHandlers: CompatibilityRouteHandlers = {
  createClientDriveFolder: handleDriveRequest,
  manageContractDocument: handleManageContractDocumentRequest,
  manageNextOSAccess: async (request) => {
    const body = await request.clone().json().catch(() => null);
    return ["resolve_current_access", "list_access_profiles", "list_responsible_directory"].includes(body?.operation)
      ? handleCurrentAccessRead(request) : handleManageNextOSAccessRequest(request);
  },
  nextosAuthorizedData: async (request) => {
    const body = await request.clone().json().catch(() => null);
    return ["list_resources", "list_related_records", "list_financial_settlements", "get_record", "get_proposal_company_identity", "get_company_branding"].includes(body?.operation)
      ? handleCurrentAuthorizedDataRead(request) : handleNextOSAuthorizedDataRequest(request);
  },
  nextosAI: handleNextosAIRequest,
  syncInstagramPortfolio: handleSyncInstagramPortfolioRequest,
  initializeCycleTasks: handleInitializeCycleTasksRequest,
};

export async function routeRequest(
  request: Request,
  handlers: CompatibilityRouteHandlers = defaultHandlers,
): Promise<Response> {
  const url = new URL(request.url);
  const urlFunction = url.searchParams.get("__nextos_function");
  const body = await request.clone().json().catch(() => null);
  const bodyFunction = typeof body?.__nextos_function === "string"
    ? body.__nextos_function
    : null;

  if (urlFunction && bodyFunction && urlFunction !== bodyFunction) {
    return Response.json(
      { error: "Rota de compatibilidade inválida.", code: "INVALID_COMPATIBILITY_ROUTE" },
      { status: 400 },
    );
  }

  const logicalFunction = urlFunction || bodyFunction;
  if (!logicalFunction) {
    return handlers.createClientDriveFolder(request);
  }

  if (logicalFunction === "manageNextOSAccess") {
    return handlers.manageNextOSAccess(request);
  }
  if (logicalFunction === "manageContractDocument") {
    return handlers.manageContractDocument(request);
  }
  if (logicalFunction === "nextosAuthorizedData") {
    return handlers.nextosAuthorizedData(request);
  }
  if (logicalFunction === "nextosAI") {
    return handlers.nextosAI(request);
  }
  if (logicalFunction === "syncInstagramPortfolio") {
    return handlers.syncInstagramPortfolio(request);
  }
  if (logicalFunction === "initializeCycleTasks" && handlers.initializeCycleTasks) {
    return handlers.initializeCycleTasks(request);
  }

  return Response.json(
    { error: "Rota de compatibilidade inválida.", code: "INVALID_COMPATIBILITY_ROUTE" },
    { status: 400 },
  );
}