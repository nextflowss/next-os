import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { handleRequest } from "./handler.ts";

Deno.serve((request) => handleRequest(request, {
  createClient: createClientFromRequest,
}));
