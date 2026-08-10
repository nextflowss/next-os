export function getGoogleDriveFileId(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (host !== "drive.google.com" && host !== "docs.google.com") return "";

    const fileMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (fileMatch?.[1]) return fileMatch[1];

    const id = url.searchParams.get("id");
    if (id && /^[a-zA-Z0-9_-]{10,}$/.test(id)) return id;
  } catch {
    return "";
  }

  return "";
}

export function getGoogleDrivePreviewUrl(value) {
  const fileId = getGoogleDriveFileId(value);
  return fileId ? `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview` : "";
}

export function getGoogleDriveThumbnailUrl(value, size = "w1600") {
  const fileId = getGoogleDriveFileId(value);
  return fileId
    ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=${encodeURIComponent(size)}`
    : "";
}

export function isGoogleDrivePreviewUrl(value) {
  return Boolean(getGoogleDrivePreviewUrl(value));
}

export function getStoredGoogleDriveUrl(media) {
  try {
    const diagnostics = JSON.parse(media?.metricas_json || "{}") || {};
    return diagnostics?.drive?.source_url || diagnostics?.drive?.preview_url || (media?.origem === "drive" ? media?.media_url || "" : "");
  } catch {
    return media?.origem === "drive" ? media?.media_url || "" : "";
  }
}
