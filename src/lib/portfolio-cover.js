import { getGoogleDriveThumbnailUrl, isGoogleDrivePreviewUrl } from "./google-drive-media";

// Capas usam primeiro a imagem permanente, nunca a URL de um vídeo como imagem.
export function getMediaCoverUrl(media) {
  if (!media) return "";
  const savedThumbnail = String(media.thumbnail_storage_url || "").trim();
  if (savedThumbnail) return savedThumbnail;

  const mediaUrl = String(media.media_storage_url || media.media_url || "").trim();
  const thumbnail = String(media.thumbnail_url || "").trim();
  const driveSource = String(media.media_url || "").trim();
  const drive = media.origem === "drive" || isGoogleDrivePreviewUrl(driveSource);
  if (drive) return thumbnail || getGoogleDriveThumbnailUrl(driveSource);
  if (thumbnail) return thumbnail;
  return media.tipo_midia === "imagem" ? mediaUrl : "";
}

export function getAutomaticWorkCover(workId, mediaItems = []) {
  if (!workId) return "";
  const candidates = (Array.isArray(mediaItems) ? mediaItems : [])
    .filter((item) => item.trabalho_id === workId && item.visivel_no_site === true)
    .sort((a, b) => Number(b.destaque === true) - Number(a.destaque === true)
      || Number(a.ordem_exibicao || 0) - Number(b.ordem_exibicao || 0)
      || Number(b.score_portfolio || 0) - Number(a.score_portfolio || 0));
  return getMediaCoverUrl(candidates.find((item) => getMediaCoverUrl(item))) || "";
}
