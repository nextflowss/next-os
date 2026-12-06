import { criarTarefa } from "@/commands/producao/tarefa.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { unwrapCommandResult } from "@/services/core/command-result";
import { buildProjectPieceBlueprints } from "@/services/producao/cycle-piece-generation.service";
import { reconcileConfirmedBatch } from "@/services/access/operational-cache";

const ALLOWED_TASK_TYPES = new Set([
  "onboarding", "planejamento", "roteiro", "gravacao", "edicao", "producao",
  "revisao", "aprovacao", "publicacao", "material_fotografico", "outro",
]);

const TYPE_LABELS = {
  onboarding: "Briefing / onboarding",
  planejamento: "Planejamento",
  roteiro: "Roteiro",
  gravacao: "Gravação",
  edicao: "Edição",
  producao: "Produção / execução",
  revisao: "Revisão / testes",
  aprovacao: "Aprovação / validação",
  publicacao: "Entrega / publicação",
  material_fotografico: "Material fotográfico",
  outro: "Outra etapa",
};

function normalizeText(value = "") {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function inferTaskType(title = "", explicit = "") {
  const requested = String(explicit || "").trim().toLowerCase();
  if (ALLOWED_TASK_TYPES.has(requested)) return requested;

  const text = normalizeText(title);
  if (/brief|onboard|coletar|levantamento inicial/.test(text)) return "onboarding";
  if (/roteir/.test(text)) return "roteiro";
  if (/grava|film|captacao|fotograf/.test(text)) return text.includes("foto") ? "material_fotografico" : "gravacao";
  if (/edit|montag|pos-produc/.test(text)) return "edicao";
  if (/planej|estrutura|mapear|requisit|escopo|arquitetura/.test(text)) return "planejamento";
  if (/test|revis|homolog|qa|validar intern/.test(text)) return "revisao";
  if (/aprova|trein|validacao cliente/.test(text)) return "aprovacao";
  if (/public|entreg|go-live|lancar|implantar em producao|implantacao final/.test(text)) return "publicacao";
  if (/desenvol|configur|implement|produz|execu|criar|constru|integrar|automatiz|setup/.test(text)) return "producao";
  return "outro";
}

function task(title, type, order) {
  return { titulo: title, tipo: inferTaskType(title, type), ordem: order };
}

function structuredTaskTemplates(raw) {
  const source = String(raw || "").trim();
  if (!source) return [];

  try {
    const parsed = JSON.parse(source);
    if (Array.isArray(parsed)) {
      return parsed.map((item, index) => {
        if (typeof item === "string") return task(item, "", index + 1);
        return task(item?.titulo || item?.nome || "Etapa " + (index + 1), item?.tipo, Number(item?.ordem || index + 1));
      }).filter((item) => item.titulo);
    }
  } catch {
    // Lista humana abaixo.
  }

  return source
    .split(/\r?\n|;/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const parts = line.split("|").map((part) => part.trim());
      return task(parts[0], parts[1], index + 1);
    });
}

export const PROJECT_TASK_MODELS = [
  { value: "drone", label: "Captação com drone" },
  { value: "audiovisual", label: "Vídeo e produção audiovisual" },
  { value: "systems", label: "Sistemas e automações" },
  { value: "web", label: "Site ou landing page" },
  { value: "general", label: "Projeto geral" },
];

const WEB_SIGNAL = /\b(?:sites?|website|landing|web|paginas?)\b/;
const SYSTEM_SIGNAL = /\b(?:sistemas?|apps?|aplicac(?:ao|oes)|softwares?|erp|crm|automac(?:ao|oes)|agentes? de ia|inteligencia artificial|chatbots?)\b/;
const VIDEO_SIGNAL = /\b(?:videos?|audiovisual|reels?|filmagem|fotografia|fotografic[ao]s?|captacao)\b/;
const VIDEO_OUTPUT = /^(?:video(?:_|$)|reels?$|storytelling$|foto$)/;

function resolveTaskModel(product, selectedModel) {
  if (PROJECT_TASK_MODELS.some(({ value }) => value === selectedModel)) return selectedModel;
  const identity = normalizeText([product?.nome_produto, product?.slug].filter(Boolean).join(" ").replaceAll("_", " "));
  const details = normalizeText([
    product?.descricao_operacional,
    ...(Array.isArray(product?.recursos_projeto) ? product.recursos_projeto : []),
    ...(Array.isArray(product?.servicos_incluidos) ? product.servicos_incluidos : []),
  ].filter(Boolean).join(" "));
  const signals = (value) => [
    ["web", WEB_SIGNAL.test(value)],
    ["systems", SYSTEM_SIGNAL.test(value)],
    ["audiovisual", VIDEO_SIGNAL.test(value)],
  ].filter(([, found]) => found).map(([model]) => model);
  if (/\b(?:drones?|skyline[ -]+capture)\b/.test(identity) && !WEB_SIGNAL.test(identity) && !SYSTEM_SIGNAL.test(identity)) return "drone";
  const fromName = signals(identity);
  if (fromName.length) return fromName.length === 1 ? fromName[0] : "";
  const candidates = new Set(signals(details));
  if (Array.isArray(product?.entregaveis) && product.entregaveis.some((item) => VIDEO_OUTPUT.test(String(item?.tipo || "")))) {
    candidates.add("audiovisual");
  }
  return candidates.size === 1 ? [...candidates][0] : "";
}

function fallbackTemplates(model, product) {
  if (model === "drone") {
    const hasPhotos = Array.isArray(product?.entregaveis)
      && product.entregaveis.some((item) => item?.tipo === "foto" && Number(item.quantidade) > 0);
    return [
      task("Confirmar briefing, local e momentos do evento", "onboarding", 1),
      task("Planejar a captação e checar condições de voo", "planejamento", 2),
      task(hasPhotos ? "Captar vídeo e fotos conforme o escopo" : "Captar vídeo conforme o escopo", "gravacao", 3),
      task("Selecionar e organizar os materiais captados", "outro", 4),
      task(hasPhotos ? "Editar o vídeo e tratar a galeria de fotos" : "Editar o vídeo", "edicao", 5),
      task("Revisar e enviar para aprovação", "aprovacao", 6),
      task("Entregar os arquivos finais", "publicacao", 7),
    ];
  }

  if (model === "web") {
    return [
      task("Coletar briefing e referências", "onboarding", 1),
      task("Definir estrutura, páginas e conteúdo", "planejamento", 2),
      task("Criar design e identidade da interface", "producao", 3),
      task("Desenvolver e configurar o projeto", "producao", 4),
      task("Revisar, testar e ajustar", "revisao", 5),
      task("Validar com o cliente", "aprovacao", 6),
      task("Publicar e entregar acessos", "publicacao", 7),
    ];
  }

  if (model === "systems") {
    return [
      task("Coletar briefing e objetivo do projeto", "onboarding", 1),
      task("Mapear requisitos, fluxos e integrações", "planejamento", 2),
      task("Configurar e desenvolver a solução", "producao", 3),
      task("Testar fluxos, permissões e integrações", "revisao", 4),
      task("Validar solução e treinar o cliente", "aprovacao", 5),
      task("Implantar e entregar acessos finais", "publicacao", 6),
    ];
  }

  if (model === "audiovisual") {
    return [
      task("Coletar briefing do projeto", "onboarding", 1),
      task("Planejar conceito, pauta e produção", "planejamento", 2),
      task("Criar roteiro", "roteiro", 3),
      task("Gravar ou captar materiais", "gravacao", 4),
      task("Editar materiais", "edicao", 5),
      task("Revisar e aprovar", "aprovacao", 6),
      task("Entregar o vídeo final", "publicacao", 7),
    ];
  }

  if (model !== "general") return [];
  return [
    task("Coletar briefing e definir objetivo", "onboarding", 1),
    task("Planejar escopo e execução", "planejamento", 2),
    task("Executar o projeto", "producao", 3),
    task("Revisar e testar", "revisao", 4),
    task("Validar com o cliente", "aprovacao", 5),
    task("Entregar o projeto", "publicacao", 6),
  ];
}

function resolveProjectTemplates(product, selectedModel) {
  const configured = structuredTaskTemplates(product?.tarefas_padrao);
  const model = configured.length ? "catalogo" : resolveTaskModel(product, selectedModel);
  const templates = (configured.length ? configured : fallbackTemplates(model, product))
    .map((item, index) => ({ ...item, ordem: Number(item.ordem || index + 1) }))
    .sort((a, b) => a.ordem - b.ordem);
  return { model, templates };
}

export function buildProjectTaskTemplates(product, selectedModel = "") {
  return resolveProjectTemplates(product, selectedModel).templates;
}

export function buildProjectStructurePreview({ project, product, existingTasks = [], selectedModel = "" }) {
  const { model, templates } = resolveProjectTemplates(product, selectedModel);
  const activeTasks = existingTasks.filter((item) => item.arquivado !== true);
  const existingTitleKeys = new Set(activeTasks.map((item) => normalizeText(item.titulo)));
  const existingStageKeys = new Set(activeTasks.map((item) => String(item.tipo || "") + "::" + Number(item.ordem || 0)));
  const pendingTemplates = templates.filter((item) => (
    !existingTitleKeys.has(normalizeText(item.titulo))
    && !existingStageKeys.has(String(item.tipo || "") + "::" + Number(item.ordem || 0))
  ));
  const deliverables = buildProjectPieceBlueprints(product);

  return {
    project,
    templates,
    pendingTemplates,
    existingTasks: activeTasks,
    deliverables,
    source: model === "catalogo" ? "catalogo" : "fallback",
    model,
    requiresModelSelection: !model,
  };
}

function dateAtProgress(project, position, total) {
  const endRaw = String(project?.prazo || "");
  if (!endRaw) return "";
  const startRaw = String(project?.data_inicio || "");
  if (!startRaw || total <= 1) return endRaw;

  const start = new Date(startRaw + "T12:00:00");
  const end = new Date(endRaw + "T12:00:00");
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return endRaw;

  const fraction = Math.min(1, Math.max(0.1, (position + 1) / total));
  const date = new Date(start.getTime() + (end.getTime() - start.getTime()) * fraction);
  return date.toISOString().slice(0, 10);
}

export async function createProjectStructure({ project, product, assignmentsByType = {}, selectedModel = "" }) {
  if (!project?.id) throw new Error("Projeto não informado.");
  if (!project?.cliente_id) throw new Error("O projeto precisa estar vinculado a um cliente.");
  if (!project?.responsavel_id) throw new Error("Defina o responsável operacional do projeto antes de gerar a estrutura.");
  if (!project?.prazo) throw new Error("Defina o prazo final do projeto antes de gerar a estrutura.");

  const existing = await authorizedDataService.listRelatedRecords("Tarefa", "projeto_id", project.id, "ordem");
  const preview = buildProjectStructurePreview({ project, product, existingTasks: existing, selectedModel });
  if (preview.requiresModelSelection) throw new Error("Escolha o modelo de tarefas do projeto antes de gerar.");
  const created = [];

  for (let index = 0; index < preview.pendingTemplates.length; index += 1) {
    const template = preview.pendingTemplates[index];
    const assignment = assignmentsByType[template.tipo];
    const ids = Array.isArray(assignment) ? assignment : assignment ? [assignment] : [];
    const responsibleIds = [...new Set([...(ids.length ? ids : [project.responsavel_id])].filter(Boolean).map(String))];
    const responsibleId = responsibleIds[0] || project.responsavel_id;
    const originalIndex = preview.templates.findIndex((item) => item.titulo === template.titulo && item.tipo === template.tipo);

    const result = await criarTarefa({
      titulo: template.titulo,
      projeto_id: project.id,
      ciclo_mensal_id: "",
      cliente_id: project.cliente_id,
      peca_conteudo_id: "",
      concluida: false,
      ordem: template.ordem,
      prazo: dateAtProgress(project, Math.max(0, originalIndex), preview.templates.length) || project.prazo || project.data_inicio || "",
      prioridade: template.ordem >= preview.templates.length - 1 ? "alta" : "normal",
      produto: product?.nome_produto || project.nome_projeto || "Projeto",
      responsavel_id: responsibleId,
      responsaveis_ids: responsibleIds,
      status: "pendente",
      tipo: template.tipo,
      checklist: "",
      descricao: "",
    }, { deferProductionSync: true });
    created.push(unwrapCommandResult(result));
  }

  await reconcileConfirmedBatch("Tarefa", created);

  return {
    created,
    skipped: preview.templates.length - preview.pendingTemplates.length,
    total: preview.templates.length,
    deliverables: preview.deliverables,
    source: preview.source,
  };
}

export function projectTaskTypeLabel(type) {
  return TYPE_LABELS[type] || "Etapa";
}
