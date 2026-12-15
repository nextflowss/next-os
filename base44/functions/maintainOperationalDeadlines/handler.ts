import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { handleRequest as runMaintenance, type MaintainOperationalDeadlinesDependencies } from "../../shared/function-handlers/maintainOperationalDeadlinesCore.ts";
export type { MaintainOperationalDeadlinesDependencies } from "../../shared/function-handlers/maintainOperationalDeadlinesCore.ts";

const defaultDependencies: MaintainOperationalDeadlinesDependencies = { createClient: createClientFromRequest };
export async function handleRequest(request: Request, dependencies: MaintainOperationalDeadlinesDependencies = defaultDependencies) {
  return runMaintenance(request, dependencies);
}
export default async function handler(request: Request) {
  return handleRequest(request);
}
