// Base44 host adapter. Native deployment imports the same core directly.
import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { handleRequest as handleCore } from "./nextosAuthorizedDataCore.ts";
import type { AuthorizedDataDependencies } from "./nextosAuthorizedDataCore.ts";
export type { AuthorizedDataDependencies } from "./nextosAuthorizedDataCore.ts";

const defaultDependencies: AuthorizedDataDependencies = { createClient: createClientFromRequest };

export async function handleRequest(request: Request, deps: AuthorizedDataDependencies = defaultDependencies) {
  return handleCore(request, deps);
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
