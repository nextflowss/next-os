import { handleRequest } from "../uploadDriveFile/handler.ts";

export default async function (request: Request): Promise<Response> {
  return handleRequest(request);
}
