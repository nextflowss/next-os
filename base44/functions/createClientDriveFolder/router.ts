import handleDriveRequest from "./handler.ts";
import handleInitializeCycleTasksRequest from "../initializeCycleTasks/handler.ts";
import handleManageContractDocumentRequest from "./compat/manageContractDocument.ts";
import handleManageNextOSAccessRequest from "./compat/manageNextOSAccess.ts";
import handleNextOSAuthorizedDataRequest from "./compat/nextosAuthorizedData.ts";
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
  manageNextOSAccess: handleManageNextOSAccessRequest,
  nextosAuthorizedData: handleNextOSAuthorizedDataRequest,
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
