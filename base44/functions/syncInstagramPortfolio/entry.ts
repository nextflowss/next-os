import { handleRequest } from "./handler.ts";

Deno.serve((request: Request) => handleRequest(request));

export default async function (request: Request): Promise<Response> {
  return handleRequest(request);
}
