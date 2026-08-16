export function getInstagramEmbedUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "instagram.com") return "";

    const match = url.pathname.match(/^\/(reel|p|tv)\/([a-zA-Z0-9_-]+)(?:\/|$)/i);
    if (!match) return "";
    const type = match[1].toLowerCase();
    const shortcode = match[2];
    return `https://www.instagram.com/${type}/${encodeURIComponent(shortcode)}/embed/`;
  } catch {
    return "";
  }
}

export function isInstagramPermalink(value) {
  return Boolean(getInstagramEmbedUrl(value));
}
