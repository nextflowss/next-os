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
  if (logicalFunction === "nextosAuthorizedData") {
    return handlers.nextosAuthorizedData(request);
  }

  return Response.json(
    { error: "Rota de compatibilidade inválida.", code: "INVALID_COMPATIBILITY_ROUTE" },
    { status: 400 },
  );
}

if (import.meta.main) {
  Deno.serve((request: Request) => routeRequest(request));
}

export default async function (request: Request): Promise<Response> {
  return routeRequest(request);
}
