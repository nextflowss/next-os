type DrivePermission = {
  id?: string;
  type?: string;
  role?: string;
  allowFileDiscovery?: boolean;
  view?: string;
  permissionDetails?: { inherited?: boolean }[];
};

function isContentLinkReader(permission: DrivePermission) {
  return permission.type === "anyone" && permission.role === "reader"
    && permission.allowFileDiscovery !== true && !permission.view;
}

// Call only after the portal has validated the tenant and selected an eligible folder.
export async function ensureDrivePortalContentReader(folderId: string, accessToken: string, fetchImpl: typeof fetch = fetch) {
  const url = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(folderId) + "/permissions";
  const headers = { authorization: "Bearer " + accessToken };
  const list = async (): Promise<DrivePermission[] | null> => {
    const params = new URLSearchParams({
      fields: "nextPageToken,permissions(id,type,role,allowFileDiscovery,view,permissionDetails(inherited))",
      pageSize: "100",
      supportsAllDrives: "true",
    });
    const items: DrivePermission[] = [];
    const seen = new Set<string>();
    for (let page = 0; page < 30; page++) {
      const response = await fetchImpl(url + "?" + params, { headers });
      if (!response.ok) return null;
      const data = await response.json();
      if (!Array.isArray(data?.permissions) || data.permissions.some((p: unknown) =>
        !p || typeof p !== "object" || !("type" in p) || typeof p.type !== "string")) return null;
      items.push(...data.permissions);
      const token = data.nextPageToken;
      if (token == null || token === "") return items;
      if (typeof token !== "string" || seen.has(token)) return null;
      seen.add(token);
      params.set("pageToken", token);
    }
    return null;
  };
  const permissions = await list();
  if (!permissions) return false;
  if (permissions.some(isContentLinkReader)) return true;

  const existing = permissions.filter((p) => p.type === "anyone");
  // A limited view or inherited grant must not be widened or normalized by this route.
  if (existing.length > 1 || existing.some((p) => !p.id || p.view
    || p.permissionDetails?.some((detail) => detail.inherited === true))) return false;

  const permissionId = existing[0]?.id;
  const target = permissionId ? url + "/" + encodeURIComponent(permissionId) : url;
  const write = await fetchImpl(target + "?supportsAllDrives=true", {
    method: permissionId ? "PATCH" : "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ ...(permissionId ? {} : { type: "anyone" }), role: "reader", allowFileDiscovery: false }),
  });
  if (!write.ok) return false;
  const verified = await list();
  return verified?.some(isContentLinkReader) ?? false;
}
