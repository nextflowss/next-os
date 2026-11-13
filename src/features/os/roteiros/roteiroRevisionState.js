import { parseRoteirosFromText } from "./exportRoteirosPDF";
import { parseRevisionActions, roteiroVideoNumber } from "./roteiroPackage";

function videoSignature(video) {
  if (!video || typeof video !== "object") return "";
  return JSON.stringify({
    titulo: String(video.titulo || "").trim(),
    gancho: String(video.gancho || "").trim(),
    ideia: String(video.ideia || video.ideia_central || "").trim(),
    mecanismo: String(video.mecanismo_retenção || video.mecanismo_retencao || "").trim(),
    motivo: String(video.motivo_compartilhar || "").trim(),
    takes: Array.isArray(video.takes) ? video.takes : [],
    cta: String(video.cta || "").trim(),
    legenda: String(video.legenda || "").trim(),
  });
}

function findVideo(packageItems, number) {
  return (Array.isArray(packageItems) ? packageItems : [])
    .find((video, index) => roteiroVideoNumber(video, index) === Number(number));
}

function packageChangedForVideo(before, after, number) {
  const previous = findVideo(before, number);
  const next = findVideo(after, number);
  if (!previous || !next) return false;
  return videoSignature(previous) !== videoSignature(next);
}

function resetsRevisionState(text = "") {
  return /(?:nova\s+gera[cç][aã]o|gerar\s+do\s+zero|come[cç]ar\s+do\s+zero|roteiros\s+novos|novos\s+roteiros|gere\s+exatamente\s+\d+\s+roteiros?\s+de\s+v[ií]deo\s+novos?)/i.test(String(text || ""));
}

export function deriveRevisionState(messages = [], fallbackPackage = []) {
  let currentPackage = [];
  let actions = {};

  for (const message of Array.isArray(messages) ? messages : []) {
    const role = String(message?.role || "");
    const content = String(message?.content ?? message?.conteudo ?? "");

    if (role === "user") {
      if (resetsRevisionState(content)) actions = {};
      const basis = currentPackage.length ? currentPackage : fallbackPackage;
      const parsed = parseRevisionActions(content, basis);
      for (const [number, action] of Object.entries(parsed.actions || {})) {
        actions[Number(number)] = action;
      }
      continue;
    }

    if (role !== "assistant") continue;
    const nextPackage = parseRoteirosFromText(content);
    if (!nextPackage.length) continue;

    if (currentPackage.length) {
      for (const [numberKey, action] of Object.entries(actions)) {
        if (action === "keep") continue;
        const number = Number(numberKey);
        if (packageChangedForVideo(currentPackage, nextPackage, number)) {
          delete actions[number];
        }
      }
    }
    currentPackage = nextPackage;
  }

  const packageBasis = currentPackage.length ? currentPackage : fallbackPackage;
  const allNumbers = (Array.isArray(packageBasis) ? packageBasis : [])
    .map((video, index) => roteiroVideoNumber(video, index))
    .filter((number) => Number.isFinite(number) && number > 0);

  const preserved = allNumbers.filter((number) => actions[number] === "keep");
  const replacements = allNumbers.filter((number) => actions[number] === "replace");
  const updates = allNumbers.filter((number) => actions[number] === "update");
  const targets = [...new Set([...replacements, ...updates])];

  return { actions, preserved, replacements, updates, targets };
}
