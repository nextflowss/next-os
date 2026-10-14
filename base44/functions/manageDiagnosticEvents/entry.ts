import handler from "./handler.ts";
Deno.serve((request: Request) => handler(request));
export default handler;
