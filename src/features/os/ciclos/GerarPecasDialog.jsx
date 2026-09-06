// @ts-nocheck
import { useState, useMemo } from "react";
import { criarPeca } from "@/commands/producao/peca.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { X, Layers, CheckCircle2, AlertTriangle, Film, Image, BookImage, Star, Megaphone } from "lucide-react";
import { unwrapCommandResult } from "@/services/core/command-result";
import { formatDateBR } from "@/lib/date-format";

function buildPecasPreview(produto) {
  if (!produto) return [];
  const pecas = [];

  const qtdVideos = Number(produto.qtd_videos || 0);
  for (let i = 1; i <= qtdVideos; i++) {
    pecas.push({ nome_peca: `Vídeo ${String(i).padStart(2, "0")}`, tipo_de_peca: qtdVideos === 1 ? "video_curto" : "reels", icon: "video" });
  }

  const qtdCards = Number(produto.qtd_cards || 0);
  for (let i = 1; i <= qtdCards; i++) {
    pecas.push({ nome_peca: `Card ${String(i).padStart(2, "0")}`, tipo_de_peca: "carrossel", icon: "card" });
  }

  const qtdArtes = Number(produto.qtd_artes_ia || 0);
  for (let i = 1; i <= qtdArtes; i++) {
    pecas.push({ nome_peca: `Arte ${String(i).padStart(2, "0")}`, tipo_de_peca: "arte_estatica", icon: "arte" });
  }

  const qtdStories = Number(produto.qtd_stories || 0);
  for (let i = 1; i <= qtdStories; i++) {
    pecas.push({ nome_peca: `Story ${String(i).padStart(2, "0")}`, tipo_de_peca: "stories", icon: "story" });
  }

  if (produto.inclui_story_sazonal) {
    pecas.push({ nome_peca: "Story sazonal", tipo_de_peca: "stories", icon: "star" });
  }

  if (produto.tem_trafego) {
    pecas.push({ nome_peca: "Consultoria de campanha / Planejamento de tráfego", tipo_de_peca: "outro", icon: "trafego" });
  }

  const qtdExtras = Number(produto.qtd_pecas_extras || 0);
  for (let i = 1; i <= qtdExtras; i++) {
    pecas.push({ nome_peca: `Entregável extra ${String(i).padStart(2, "0")}`, tipo_de_peca: "outro", icon: "extra" });
  }

  return pecas;
}

const ICON_MAP = {
  video: <Film className="h-4 w-4 text-next-pink" />,
  card: <BookImage className="h-4 w-4 text-next-cyan" />,
  arte: <Image className="h-4 w-4 text-next-purple" />,
  story: <Layers className="h-4 w-4 text-yellow-400" />,
  star: <Star className="h-4 w-4 text-yellow-400" />,
  trafego: <Megaphone className="h-4 w-4 text-orange-400" />,
  extra: <Layers className="h-4 w-4 text-muted-foreground" />,
};

export function GerarPecasDialog({ ciclo, produto, cliente, onClose, onSuccess }) {
  const [step, setStep] = useState("preview"); // "preview" | "saving" | "success" | "empty"
  const [skipped, setSkipped] = useState(0);
  const [created, setCreated] = useState(0);

  const pecasPreview = useMemo(() => buildPecasPreview(produto), [produto]);

  const handleConfirm = async () => {
    setStep("saving");
    try {
      const existing = await authorizedDataService.listRelatedRecords("PecaConteudo", "ciclo_mensal_id", ciclo.id, "ordem_da_peca");
      const existingNames = new Set(existing.map((p) => p.nome_peca));

      const toCreate = pecasPreview.filter((p) => !existingNames.has(p.nome_peca));
      const skippedCount = pecasPreview.length - toCreate.length;

      for (let i = 0; i < toCreate.length; i++) {
        const peca = toCreate[i];
        unwrapCommandResult(await criarPeca({
          nome_peca: peca.nome_peca,
          tipo_de_peca: peca.tipo_de_peca,
          status_da_peca: "producao",
          ciclo_mensal_id: ciclo.id,
          cliente_id: ciclo.cliente_id,
          prazo: ciclo.prazo_do_mes || "",
          produto: produto?.nome_produto || "",
          responsavel_id: ciclo.responsavel_id || "",
          publicado: false,
          ordem_da_peca: i + 1 + skippedCount,
        }));
      }

      setCreated(toCreate.length);
      setSkipped(skippedCount);
      setStep("success");
      if (onSuccess) onSuccess();
    } catch (err) {
      window.alert(err.message || "Erro ao gerar entregáveis.");
      setStep("preview");
    }
  };

  if (!produto) {
    return (
      <div className="os-modal-overlay fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
        <div className="mx-auto my-4 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-6 touch-pan-y" onClick={(e) => e.stopPropagation()}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-black text-foreground">Gerar entregáveis do ciclo</h2>
            <button onClick={onClose} className="text-foreground/40 hover:text-foreground"><X className="h-5 w-5" /></button>
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-4 text-yellow-400">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <p className="text-sm">Este ciclo não tem produto do catálogo vinculado. Vincule um produto ao contrato para gerar entregáveis automaticamente.</p>
          </div>
          <button onClick={onClose} className="mt-4 w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60">Fechar</button>
        </div>
      </div>
    );
  }

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={step === "saving" ? undefined : onClose}>
      <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-black text-foreground">Gerar entregáveis do ciclo</h2>
          {step !== "saving" && (
            <button onClick={onClose} className="text-foreground/40 hover:text-foreground"><X className="h-5 w-5" /></button>
          )}
        </div>

        {/* SUCCESS */}
        {step === "success" && (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <CheckCircle2 className="h-12 w-12 text-green-400" />
              <p className="text-lg font-bold text-foreground">Entregáveis gerados com sucesso!</p>
              <p className="text-sm text-muted-foreground">
                {created} {created === 1 ? "entregável criado" : "entregáveis criados"}.
                {skipped > 0 && ` ${skipped} já existia${skipped > 1 ? "m" : ""} e foi${skipped > 1 ? "ram" : ""} mantida${skipped > 1 ? "s" : ""}.`}
              </p>
            </div>
            <button onClick={onClose} className="w-full rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">
              Fechar
            </button>
          </div>
        )}

        {/* PREVIEW / SAVING */}
        {(step === "preview" || step === "saving") && (
          <>
            {/* Ciclo info */}
            <div className="mb-4 rounded-xl border border-border bg-secondary p-4 space-y-1">
              <p className="text-sm font-semibold text-foreground">{ciclo.nome_ciclo}</p>
              <p className="text-xs text-muted-foreground">Cliente: {cliente?.nome || "—"}</p>
              <p className="text-xs text-muted-foreground">Plano: {produto.nome_produto}</p>
              <p className="text-xs text-muted-foreground">Data limite do ciclo: {formatDateBR(ciclo.prazo_do_mes)}</p>
            </div>

            {/* Preview list */}
            {pecasPreview.length === 0 ? (
              <div className="flex items-center gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-4 text-yellow-400">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <p className="text-sm">Nenhum entregável configurado no catálogo para este plano.</p>
              </div>
            ) : (
              <>
                <p className="mb-3 text-sm font-semibold text-foreground">{pecasPreview.length} entregáveis serão criados:</p>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {pecasPreview.map((peca, idx) => (
                    <div key={idx} className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-2.5">
                      {ICON_MAP[peca.icon]}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{peca.nome_peca}</p>
                        <p className="text-xs text-muted-foreground capitalize">{peca.tipo_de_peca?.replaceAll("_", " ")}</p>
                      </div>
                      <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">briefing</span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted-foreground">Entregáveis já existentes não serão duplicados.</p>
              </>
            )}

            {!ciclo.responsavel_id ? (
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-4 text-yellow-400">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <p className="text-sm">Atribua o responsável operacional do ciclo antes de gerar entregáveis.</p>
              </div>
            ) : null}

            <div className="mt-5 flex gap-3">
              <button onClick={onClose} disabled={step === "saving"} className="flex-1 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60 disabled:opacity-50">
                Cancelar
              </button>
              <button
                onClick={() => void handleConfirm()}
                disabled={step === "saving" || pecasPreview.length === 0 || !ciclo.responsavel_id}
                className="flex-1 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {step === "saving" ? "Gerando..." : "Confirmar e gerar"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
