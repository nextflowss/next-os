import handleDriveRequest from "./handler.ts";
import handleManageNextOSAccessRequest from "../../shared/function-handlers/manageNextOSAccess.ts";
import handleNextOSAuthorizedDataRequest from "../../shared/function-handlers/nextosAuthorizedData.ts";

type RequestHandler = (request: Request) => Promise<Response>;

export type CompatibilityRouteHandlers = {
  createClientDriveFolder: RequestHandler;
  manageNextOSAccess: RequestHandler;
  nextosAuthorizedData: RequestHandler;
};

const defaultHandlers: CompatibilityRouteHandlers = {
  createClientDriveFolder: handleDriveRequest,
  manageNextOSAccess: handleManageNextOSAccessRequest,
  nextosAuthorizedData: handleNextOSAuthorizedDataRequest,
};

export async function routeRequest(
  request: Request,
  handlers: CompatibilityRouteHandlers = defaultHandlers,
): Promise<Response> {
  const url = new URL(request.url);
  if (!url.searchParams.has("__nextos_function")) {
    return handlers.createClientDriveFolder(request);
  }

  const logicalFunction = url.searchParams.get("__nextos_function");
  if (logicalFunction === "manageNextOSAccess") {
    return handlers.manageNextOSAccess(request);
  }
  if (logicalFunction === "nextosAuthorizedData") {
    return handlers.nextosAuthorizedData(request);
  }

  return Response.json(
    { error: "Rota de compatibilidade inválida.", code: "INVALID_COMPATIBILITY_ROUTE" },
    { status: 400 },
  );
}

export default async function (request: Request): Promise<Response> {
  return routeRequest(request);
}
