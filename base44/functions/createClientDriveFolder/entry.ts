import { routeRequest } from "./router.ts";

Deno.serve((request: Request) => routeRequest(request));

export default async function (request: Request): Promise<Response> {
  return routeRequest(request);
}
