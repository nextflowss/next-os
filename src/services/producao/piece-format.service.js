export const PIECE_FORMAT_OPTIONS = [
  { value: "video_curto", label: "Vídeo", prefix: "Vídeo" },
  { value: "reels", label: "Reel", prefix: "Reel" },
  { value: "storytelling", label: "Storytelling", prefix: "Storytelling" },
  { value: "criativo_campanha", label: "Criativo de campanha", prefix: "Criativo" },
  { value: "video_institucional", label: "Vídeo institucional", prefix: "Vídeo institucional" },
  { value: "carrossel", label: "Carrossel", prefix: "Carrossel" },
  { value: "arte_estatica", label: "Arte estática", prefix: "Arte" },
  { value: "stories", label: "Stories", prefix: "Story" },
  { value: "capa", label: "Capa", prefix: "Capa" },
  { value: "thumbnail", label: "Thumbnail", prefix: "Thumbnail" },
  { value: "foto", label: "Foto", prefix: "Foto" },
  { value: "outro", label: "Outro", prefix: "Entregável" },
];

const BY_VALUE = new Map(PIECE_FORMAT_OPTIONS.map((item) => [item.value, item]));

export function pieceFormatLabel(value) {
  return BY_VALUE.get(String(value || ""))?.label || "Entregável";
}

export function pieceFormatPrefix(value) {
  return BY_VALUE.get(String(value || ""))?.prefix || "Entregável";
}

export function isMultiFilePieceFormat(value) {
  return ["carrossel", "foto"].includes(String(value || ""));
}

function normalized(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function renameStandardPieceForFormat(currentName, currentType, nextType) {
  const name = String(currentName || "").trim();
  if (!name) return pieceFormatPrefix(nextType);

  const suffixMatch = name.match(/\s+(\d{1,3})$/);
  const suffix = suffixMatch?.[1] || "";
  const base = suffix ? name.slice(0, suffixMatch.index).trim() : name;
  const currentPrefixes = new Set([
    pieceFormatPrefix(currentType),
    pieceFormatLabel(currentType),
    ...(String(currentType || "") === "reels" ? ["Vídeo", "Reels"] : []),
  ].map(normalized));

  if (!currentPrefixes.has(normalized(base))) return name;
  return `${pieceFormatPrefix(nextType)}${suffix ? ` ${suffix}` : ""}`;
}
