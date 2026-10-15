import { handleRequest } from "./handler.ts";
Deno.serve((request: Request) => handleRequest(request));
export default handleRequest;
