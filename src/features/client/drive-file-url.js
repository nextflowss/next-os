/**
 * Return only an official Drive file-view URL. The saved finalUrl is authoritative;
 * never choose a video by its filename or append the portal's bearer token.
 * Folder links and non-Drive URLs are intentionally not playback targets.
 */
export function driveFileViewUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";

  try {
    const source = new URL(value.trim());
    if (source.protocol !== "https:" || source.hostname !== "drive.google.com"
      || source.username || source.password || source.port) return "";

    const pathMatch = source.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/(?:view|preview|edit))?\/?$/);
    const queryId = ["/open", "/uc"].includes(source.pathname)
      ? source.searchParams.get("id") : "";
    const fileId = pathMatch?.[1] || queryId || "";
    if (!/^[A-Za-z0-9_-]+$/.test(fileId)) return "";

    const target = new URL(`https://drive.google.com/file/d/${fileId}/view`);
    // Some shared files require their Drive resource key. It is not a Next token.
    const resourceKey = source.searchParams.get("resourcekey");
    if (resourceKey && /^[A-Za-z0-9_-]+$/.test(resourceKey)) {
      target.searchParams.set("resourcekey", resourceKey);
    }
    return target.toString();
  } catch {
    return "";
  }
}
