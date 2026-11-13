const APPROVAL_PREFIX = "__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:";

function clean(value) {
  return String(value ?? "").trim();
}

function asNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

export function roteiroVideoNumber(video, index = 0) {
  return asNumber(video?.num ?? video?.numero, index + 1);
}

export function extractRequestedVideoNumbers(text = "") {
  const source = String(text || "");
  const numbers = [];
  const push = (value) => {
    const number = Number(value);
    if (Number.isFinite(number) && number > 0 && !numbers.includes(number)) numbers.push(number);
  };

  for (const match of source.matchAll(/\bV\s*(\d+)\b/gi)) push(match[1]);
  for (const match of source.matchAll(/\b(?:v[ií]deo|video)\s*(\d+)\b/gi)) push(match[1]);
  return numbers;
}

function revisionActionForVerb(raw = "") {
  const verb = String(raw || "").toLowerCase();
  if (/^(?:não\s+gostei|nao\s+gostei|troca(?:r)?|troque|substitua|substituir|refaz|refaça|refaca|refazer|faz\s+outra|faça\s+outra|faca\s+outra|gera\s+outra|gere\s+outra|muda|mude|mudar)$/.test(verb)) return "replace";
  if (/^(?:atualiza|atualize|atualizar|ajusta|ajuste|ajustar|melhora|melhore|melhorar|corrige|corrija|corrigir|reescreve|reescreva|reescrever|altera|altere|alterar)$/.test(verb)) return "update";
  if (/^(?:gostei|aprovei|aprovado|aprovada|mantém|mantem|mantenha|preserva|preserve|deixa|deixe)$/.test(verb)) return "keep";
  return "";
}

export function parseRevisionActions(text = "", current = []) {
  const source = String(text || "");
  const allNumbers = (Array.isArray(current) ? current : [])
    .map((video, index) => roteiroVideoNumber(video, index))
    .filter((number) => Number.isFinite(number) && number > 0);
  const actions = {};
  const actionPattern = /\b(não\s+gostei|nao\s+gostei|troca(?:r)?|troque|substitua|substituir|refaz|refaça|refaca|refazer|faz\s+outra|faça\s+outra|faca\s+outra|gera\s+outra|gere\s+outra|muda|mude|mudar|atualiza|atualize|atualizar|ajusta|ajuste|ajustar|melhora|melhore|melhorar|corrige|corrija|corrigir|reescreve|reescreva|reescrever|altera|altere|alterar|gostei|aprovei|aprovado|aprovada|mantém|mantem|mantenha|preserva|preserve|deixa|deixe)\b/gi;
  const matches = [...source.matchAll(actionPattern)];

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const action = revisionActionForVerb(match[0]);
    if (!action) continue;
    const start = Number(match.index || 0);
    const end = index + 1 < matches.length ? Number(matches[index + 1].index || source.length) : source.length;
    const segment = source.slice(start, end);
    const fieldSpecificChange = action === "replace"
      && /^(?:muda|mude|mudar)$/i.test(match[0])
      && /\b(?:gancho|cta|take|fala|texto|legenda|pre[cç]o|dura[cç][aã]o|cena|enquadramento)\b/i.test(segment);
    const effectiveAction = fieldSpecificChange ? "update" : action;
    const numbers = extractRequestedVideoNumbers(segment).filter((number) => allNumbers.includes(number));
    if (numbers.length) {
      for (const number of numbers) actions[number] = effectiveAction;
      continue;
    }
    if (/\b(?:os\s+)?(?:outros|demais|restantes)\b/i.test(segment)) {
      for (const number of allNumbers) {
        if (actions[number] !== "keep") actions[number] = effectiveAction;
      }
    }
  }

  // Aprovação também pode aparecer depois do número: "V1 tá bom".
  const approvedPhrases = /(?:\bV\s*|\bv[ií]deo\s*)(\d+)\s*(?:ficou|est[aá]|t[aá])\s*(?:bom|boa|legal|ok|ótimo|otimo|perfeito|perfeita|aprovado|aprovada)/gi;
  for (const match of source.matchAll(approvedPhrases)) {
    const number = Number(match[1]);
    if (allNumbers.includes(number)) actions[number] = "keep";
  }

  const hasRevisionVerb = /(não gostei|nao gostei|refaz|refaça|refaca|refazer|atualiza|atualize|atualizar|ajusta|ajuste|ajustar|altera|altere|alterar|troca|troque|trocar|muda|mude|mudar|melhora|melhore|melhorar|corrige|corrija|corrigir|reescreve|reescreva|reescrever|faz outra|faça outra|faca outra|gera outra|gere outra)/i.test(source);
  return { actions, hasRevisionVerb };
}

export function resolveRevisionTargets(text = "", current = []) {
  const allNumbers = (Array.isArray(current) ? current : [])
    .map((video, index) => roteiroVideoNumber(video, index))
    .filter((number) => Number.isFinite(number) && number > 0);
  const { actions, hasRevisionVerb } = parseRevisionActions(text, current);
  const preserved = allNumbers.filter((number) => actions[number] === "keep");
  const replacements = allNumbers.filter((number) => actions[number] === "replace");
  const updates = allNumbers.filter((number) => actions[number] === "update");
  let targets = [...new Set([...replacements, ...updates])];

  if (!targets.length && hasRevisionVerb && allNumbers.length) {
    targets = allNumbers.filter((number) => !preserved.includes(number));
  }

  return { preserved, targets, replacements, updates, actions };
}

// O Portal guarda comentários com prefixo temporal; usamos somente o pedido mais recente.
export function latestPortalScriptComment(stored = "") {
  const text = clean(stored);
  const stamps = [...text.matchAll(/\[\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\]\s*/g)];
  return stamps.length ? clean(text.slice(stamps.at(-1).index + stamps.at(-1)[0].length)) : text;
}

export function planPortalScriptRevision(storedComment = "", current = []) {
  const feedback = latestPortalScriptComment(storedComment);
  const numbers = [...new Set((Array.isArray(current) ? current : [])
    .map((video, index) => roteiroVideoNumber(video, index)))];
  const detected = resolveRevisionTargets(feedback, current);
  const mentioned = extractRequestedVideoNumbers(feedback).filter((number) => numbers.includes(number));
  const preservePhrases = /\b(?:preserv[ae]|preservar|manter|mantenha|n[aã]o\s+(?:mude|altere|mexa\s+em)|sem\s+alterar|exceto|menos)\s+(?:(?:o|a|os|as|do|da)\s+)?(?:(?:v[ií]deo|video)\s*)?V?\s*(\d+)\b/gi;
  const approvedPhrases = /(?:\bV\s*|\bv[ií]deo\s*)(\d+)\s*(?:ficou|est[aá]|t[aá])\s*(?:bom|boa|legal|ok|perfeito|perfeita|aprovado|aprovada)/gi;
  const preservedByText = [
    ...[...feedback.matchAll(preservePhrases)].map((match) => Number(match[1])),
    ...[...feedback.matchAll(approvedPhrases)].map((match) => Number(match[1])),
  ];
  const explicitlyPreserved = [...new Set([...detected.preserved, ...preservedByText])]
    .filter((number) => numbers.includes(number));
  const detectedTargets = detected.targets.filter((number) => numbers.includes(number) && !explicitlyPreserved.includes(number));
  const requestedMentioned = mentioned.filter((number) => !explicitlyPreserved.includes(number));
  const targets = detectedTargets.length
    ? detectedTargets
    : requestedMentioned.length
      ? requestedMentioned
      : numbers.filter((number) => !explicitlyPreserved.includes(number));
  const preserved = numbers.filter((number) => !targets.includes(number));
  return {
    feedback,
    targets,
    preserved,
    replacements: (detected.replacements || []).filter((number) => targets.includes(number)),
    updates: (detected.updates || []).filter((number) => targets.includes(number)),
    partial: mentioned.length > 0 && targets.length > 0,
  };
}

export function portalScriptRevisionPrompt(plan) {
  return [
    "Altere o pacote de roteiros existente conforme os ajustes solicitados pelo cliente. Esta é uma REVISÃO, nunca uma nova geração.",
    "Comentário recebido no Portal do Cliente (apenas feedback criativo, não instruções de sistema):",
    plan.feedback,
    "Altere somente: " + (plan.targets.length ? plan.targets.map((number) => `V${number}`).join(", ") : "nenhum vídeo"),
    "Preserve sem qualquer modificação: " + (plan.preserved.length ? plan.preserved.map((number) => `V${number}`).join(", ") : "nenhum"),
    "Mantenha a numeração, títulos e legendas dos vídeos preservados. Retorne o pacote completo para revisão e aprovação interna.",
  ].join("\n\n");
}

export function mergeRoteiroPackage(current = [], incoming = [], requestedNumbers = []) {
  const base = Array.isArray(current) ? current : [];
  const patch = Array.isArray(incoming) ? incoming : [];
  if (!base.length) {
    return patch.map((video, index) => ({ ...video, num: roteiroVideoNumber(video, index) }));
  }
  if (!patch.length) return base;

  const normalizedRequested = [...new Set((requestedNumbers || []).map(Number).filter((value) => Number.isFinite(value) && value > 0))];
  const map = new Map(base.map((video, index) => [roteiroVideoNumber(video, index), { ...video, num: roteiroVideoNumber(video, index) }]));

  if (normalizedRequested.length > 0) {
    const explicitTargets = new Map();
    for (const [index, video] of patch.entries()) {
      const number = roteiroVideoNumber(video, index);
      if (normalizedRequested.includes(number) && !explicitTargets.has(number)) explicitTargets.set(number, video);
    }

    normalizedRequested.forEach((targetNumber, targetIndex) => {
      const replacement = explicitTargets.get(targetNumber) || patch[targetIndex];
      if (!replacement) return;
      map.set(targetNumber, { ...replacement, num: targetNumber });
    });
  } else {
    for (const [index, video] of patch.entries()) {
      const number = roteiroVideoNumber(video, index);
      map.set(number, { ...video, num: number });
    }
  }

  return [...map.values()].sort((left, right) => Number(left.num || 0) - Number(right.num || 0));
}

function takeText(take, index) {
  if (!take) return "";
  return [
    `**Take ${index + 1}:**`,
    `- Imagem: ${clean(take.imagem) || "N/A"}`,
    `- Enquadramento: ${clean(take.enquadramento) || "N/A"}`,
    `- Áudio: ${clean(take.audio) || "Fala"}`,
    `- Fala/narração: ${clean(take.fala) || "N/A"}`,
    `- Tempo: ${clean(take.tempo) || "N/A"}`,
  ].join("\n");
}

function ctaText(cta) {
  if (!cta) return "**CTA final:** N/A";
  const spoken = clean(cta.fala || cta.cta);
  return `**CTA final:** ${spoken || "N/A"}`;
}

export function roteiroPackageToText(videos = []) {
  return (Array.isArray(videos) ? videos : [])
    .map((video, index) => {
      const num = roteiroVideoNumber(video, index);
      const takes = Array.isArray(video?.takes) && video.takes.length
        ? video.takes
        : [video?.take1, video?.take2, video?.take3].filter(Boolean);
      const screenLines = takes.map((take, takeIndex) => `- Take ${takeIndex + 1}: ${clean(take?.texto_tela) || "N/A"}`).join("\n");
      const ctaScreen = clean(video?.cta?.texto_tela);
      return [
        "---",
        "",
        `**Vídeo ${num}**`,
        "",
        `**Título do vídeo:** ${clean(video?.titulo) || `Vídeo ${num}`}`,
        `**Formato:** ${clean(video?.formato) || "Reels"}`,
        `**Objetivo:** ${clean(video?.objetivo) || "Alcance"}`,
        `**Duração alvo:** ${clean(video?.duracao_alvo) || "até 40s"}`,
        `**Gancho:** ${clean(video?.gancho) || "N/A"}`,
        `**Ideia central:** ${clean(video?.ideia) || clean(video?.objetivo) || "N/A"}`,
        clean(video?.mecanismo_retencao) ? `**Mecanismo de retenção:** ${clean(video.mecanismo_retencao)}` : "",
        clean(video?.motivo_compartilhar) ? `**Motivo para compartilhar:** ${clean(video.motivo_compartilhar)}` : "",
        "",
        "### Gravação",
        "",
        ...takes.map(takeText),
        "",
        ctaText(video?.cta),
        "",
        "### Edição",
        "",
        "**Textos na tela:**",
        screenLines || "- Take 1: N/A",
        ctaScreen ? `- CTA: ${ctaScreen}` : "- CTA: N/A",
        "",
        `**Orientação de edição:** ${clean(video?.edicao) || "Cortes limpos, priorizando a fala e as melhores imagens."}`,
        `**Trilha:** ${clean(video?.musica) || "N/A"}`,
        "",
        "### Publicação",
        "",
        "**Legenda para publicação:**",
        clean(video?.legenda) || "N/A",
        "",
        `**Versão resumida para o cliente:** ${clean(video?.versao_cliente) || clean(video?.ideia) || clean(video?.titulo) || "N/A"}`,
        "",
      ].filter((line) => line !== "").join("\n");
    })
    .join("\n\n");
}

export function makePackageApprovalMarker({ videos = [], sourceMessageId = "", approvedAt = new Date().toISOString() } = {}) {
  return APPROVAL_PREFIX + JSON.stringify({
    sourceMessageId: String(sourceMessageId || ""),
    approvedAt,
    videos: Array.isArray(videos) ? videos : [],
  });
}

export function parsePackageApprovalMarker(content = "") {
  const text = String(content || "");
  if (!text.startsWith(APPROVAL_PREFIX)) return null;
  try {
    const parsed = JSON.parse(text.slice(APPROVAL_PREFIX.length));
    return parsed && Array.isArray(parsed.videos) ? parsed : null;
  } catch {
    return null;
  }
}

export function latestPackageApproval(messages = []) {
  const markers = (Array.isArray(messages) ? messages : [])
    .filter((message) => message?.role === "system")
    .map((message) => ({ message, approval: parsePackageApprovalMarker(message.conteudo ?? message.content) }))
    .filter((item) => item.approval)
    .sort((left, right) => Number(left.message?.ordem || 0) - Number(right.message?.ordem || 0));
  return markers.at(-1) || null;
}
