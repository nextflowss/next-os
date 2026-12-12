// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { authorizedDataService } from "@/services/access/access.service";
import { arquivarTrabalho, atualizarTrabalho, criarTrabalho, restaurarTrabalho } from "@/commands/portfolio/trabalho.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { ExternalLink, Instagram, Link2, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { getGoogleDrivePreviewUrl, getGoogleDriveThumbnailUrl, getStoredGoogleDriveUrl, isGoogleDrivePreviewUrl } from "@/lib/google-drive-media";
import { getInstagramEmbedUrl } from "@/lib/instagram-media";
import { getAutomaticWorkCover } from "@/lib/portfolio-cover";
import { CompactActionsMenu } from "@/components/os/CompactActionsMenu";

export default function OSTrabalhos() {
  const [items, setItems] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [mediaItems, setMediaItems] = useState([]);
  const [activeTab, setActiveTab] = useState("cases");
  const [syncingInstagram, setSyncingInstagram] = useState(false);
  const [instagramSyncError, setInstagramSyncError] = useState("");
  const [instagramSyncInfo, setInstagramSyncInfo] = useState(null);
  const [showCollabModal, setShowCollabModal] = useState(false);
  const [editingCollaboration, setEditingCollaboration] = useState(null);

  const load = async () => {
    if (!items.length && !mediaItems.length) setLoading(true);
    try {
      const data = await authorizedDataService.listResources(["Trabalho", "Cliente", "MidiaPortfolio"]);
      const trabalhosData = data.Trabalho || [];
      const clientesData = data.Cliente || [];
      const mediasData = data.MidiaPortfolio || [];
      setItems(trabalhosData);
      setClientes(clientesData);
      setMediaItems(mediasData.sort((a, b) => Number(b.score_portfolio || 0) - Number(a.score_portfolio || 0)));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const getClient = (id) => clientes.find((item) => item.id === id);
  const displayedItems = items.filter((item) => showArchived || item.arquivado !== true);

  const syncInstagram = async () => {
    setSyncingInstagram(true);
    setInstagramSyncError("");
    try {
      const result = await invokeNextOSBackendFunction("syncInstagramPortfolio", {});
      setInstagramSyncInfo(result || null);
      setActiveTab("instagram");
      void load();
    } catch (error) {
      setInstagramSyncInfo(null);
      setInstagramSyncError(error?.message || "Não foi possível sincronizar o Instagram.");
      setActiveTab("instagram");
    } finally {
      setSyncingInstagram(false);
    }
  };

  const updateMedia = async (id, patch) => {
    const previous = mediaItems;
    setMediaItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
    try {
      await authorizedDataService.command("MidiaPortfolio", "update", { id, data: patch });
      if (patch.trabalho_id) {
        const media = mediaItems.find((item) => item.id === id) || {};
        const trabalho = items.find((item) => item.id === patch.trabalho_id);
        const coverUrl = media.thumbnail_url || media.media_url || "";
        if (trabalho && !trabalho.capa && coverUrl) {
          await authorizedDataService.command("Trabalho", "update", { id: trabalho.id, data: { capa: coverUrl } });
          setItems((current) => current.map((item) => item.id === trabalho.id ? { ...item, capa: coverUrl } : item));
        }
      }
    } catch (error) {
      setMediaItems(previous);
      setInstagramSyncError(error?.message || "Não foi possível atualizar a mídia.");
    }
  };

  const openCollaborationModal = (item = null) => {
    setInstagramSyncError("");
    setEditingCollaboration(item);
    setShowCollabModal(true);
  };

  const resolveCollaboration = (payload) => invokeNextOSBackendFunction("syncInstagramPortfolio", {
    operation: "resolve_collaboration",
    collaboration: payload,
  });

  const saveCollaboration = async (payload, existingItem) => {
    let result;
    if (existingItem?.id) {
      const record = await authorizedDataService.command("MidiaPortfolio", "update", { id: existingItem.id, data: payload });
      result = { ok: true, operation: "update_collaboration", total: 1, item: record, connectionMode: "next_meta_app" };
    } else {
      result = await invokeNextOSBackendFunction("syncInstagramPortfolio", {
        operation: "import_collaboration",
        collaboration: payload,
      });
    }
    setInstagramSyncError("");
    setInstagramSyncInfo({ ...(result || {}), collaborationImport: true });
    setActiveTab("instagram");
    setShowCollabModal(false);
    if (payload.trabalho_id) {
      const trabalho = items.find((item) => item.id === payload.trabalho_id);
      const coverUrl = payload.thumbnail_url || payload.media_url || "";
      if (trabalho && !trabalho.capa && coverUrl) {
        try {
          await authorizedDataService.command("Trabalho", "update", { id: trabalho.id, data: { capa: coverUrl } });
        } catch { /* capa é best-effort; o load() retonar o estado real */ }
      }
    }
    void load();
    setEditingCollaboration(null);
    return result;
  };

  const deleteCollaboration = async (media) => {
    if (!media?.id || !window.confirm("Excluir esta colaboração do portfólio?")) return;
    const previous = mediaItems;
    setInstagramSyncError("");
    setMediaItems((current) => current.filter((item) => item.id !== media.id));
    setInstagramSyncInfo({ ok: true, collaborationImport: true, collaborationDeleted: true, total: 1 });
    try {
      await invokeNextOSBackendFunction("syncInstagramPortfolio", {
        operation: "delete_collaboration",
        collaboration: { id: media.id },
      });
    } catch (error) {
      setMediaItems(previous);
      setInstagramSyncInfo(null);
      setInstagramSyncError(error?.message || "Não foi possível excluir esta colaboração.");
      setActiveTab("instagram");
    }
  };

  return (
    <div className="os-page">
      <div className="os-page-header flex items-center justify-between mb-5 gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-foreground">Trabalhos / portfólio</h1>
          <p className="text-muted-foreground text-sm">Cases, publicações e materiais prontos para o site</p>
        </div>
        <div className="flex items-center gap-2">
          <CompactActionsMenu items={[
            { key: "sync-instagram", label: syncingInstagram ? "Sincronizando Instagram..." : "Sincronizar Instagram", icon: RefreshCw, disabled: syncingInstagram, onSelect: () => void syncInstagram() },
            { key: "collaboration", label: "Adicionar colaboração", icon: Link2, onSelect: () => openCollaborationModal() },
            { key: "archived", label: showArchived ? "Ocultar arquivados" : "Ver arquivados", hidden: activeTab !== "cases", onSelect: () => setShowArchived((current) => !current) },
          ]} />
          <button onClick={() => { setActiveTab("cases"); setModal({ visivel_no_site: true, destaque_home: false }); }}
            className="flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm">
            <Plus className="w-4 h-4" /> Novo case
          </button>
        </div>
      </div>

      <div className="os-segment-strip mb-6 inline-flex rounded-xl border border-border bg-secondary p-1">
        <button type="button" aria-pressed={activeTab === "cases"} onClick={() => setActiveTab("cases")} className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${activeTab === "cases" ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"}`}>Cases</button>
        <button type="button" aria-pressed={activeTab === "instagram"} onClick={() => setActiveTab("instagram")} className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${activeTab === "instagram" ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"}`}><Instagram className="h-4 w-4" /> Instagram <span className="text-xs text-muted-foreground">{mediaItems.length}</span></button>
      </div>

      {activeTab === "instagram" && instagramSyncError && (
        <div className="mb-5 rounded-2xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-200">
          <strong className="block text-red-100">Instagram não sincronizado corretamente.</strong>
          <span className="mt-1 block">{instagramSyncError}</span>
        </div>
      )}
      {activeTab === "instagram" && instagramSyncInfo && !instagramSyncError && (
        <div className="mb-5 rounded-2xl border border-green-500/20 bg-green-500/10 p-4 text-sm text-green-200">
          {instagramSyncInfo.collaborationDeleted
            ? "Colaboração excluída do portfólio."
            : <>{instagramSyncInfo.collaborationImport ? "Colaboração importada" : "Sincronização concluída"} via <strong>{instagramSyncInfo.connectionMode === "next_meta_app" ? "Meta App da Next" : instagramSyncInfo.connectionMode === "facebook_pages" ? "Facebook Pages" : "Instagram Login"}</strong>. {Number(instagramSyncInfo.total || 0)} mídia(s) processada(s).</>}
        </div>
      )}

      {loading && items.length === 0 && mediaItems.length === 0 ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 border-4 border-border border-t-next-pink rounded-full animate-spin" />
        </div>
      ) : activeTab === "instagram" ? (
        <InstagramMediaLibrary mediaItems={mediaItems} trabalhos={displayedItems} onUpdate={updateMedia} onEdit={openCollaborationModal} onDelete={deleteCollaboration} />
      ) : displayedItems.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-10 text-center text-muted-foreground">Nenhum case cadastrado. Você pode criar um case e depois vincular as melhores publicações do Instagram.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {displayedItems.map((item) => {
            const client = getClient(item.cliente_id);
            const linkedCount = mediaItems.filter((media) => media.trabalho_id === item.id).length;
            return (
              <div key={item.id} className="os-portfolio-card bg-card border border-border rounded-2xl p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-foreground font-bold text-lg">{item.nome_do_trabalho}</h3>
                    <p className="text-foreground/50 text-sm">{client?.nome || item.categoria || "Sem cliente"}</p>
                  </div>
                  <button onClick={() => setModal(item)} className="text-foreground/40 hover:text-foreground text-xs">Editar</button>
                </div>
                <p className="text-foreground/50 text-sm mt-3 line-clamp-3">{item.resumo || item.desafio || "Sem resumo cadastrado."}</p>
                <div className="flex items-center gap-2 mt-4 flex-wrap text-xs">
                  <span className={`px-2 py-1 rounded-full border ${item.visivel_no_site ? "border-green-500/20 bg-green-500/10 text-green-400" : "border-border text-muted-foreground"}`}>
                    {item.visivel_no_site ? "Visível" : "Oculto"}
                  </span>
                  <span className={`px-2 py-1 rounded-full border ${item.destaque_home ? "border-next-pink/20 bg-next-pink/10 text-next-pink" : "border-border text-muted-foreground"}`}>
                    {item.destaque_home ? "Destaque" : "Normal"}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-border text-muted-foreground"><Link2 className="h-3 w-3" /> {linkedCount} mídia{linkedCount === 1 ? "" : "s"}</span>
                  {item.arquivado === true && <span className="px-2 py-1 rounded-full border border-amber-500/20 bg-amber-500/10 text-amber-400">Arquivado</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modal && <TrabalhoModal item={modal.id ? modal : null} clientes={clientes} mediaItems={mediaItems} onClose={() => setModal(null)} onSave={load} onFailure={() => setModal(modal)} />}
      {showCollabModal && <CollaborationModal key={editingCollaboration?.id || "new-collaboration"} initialItem={editingCollaboration} trabalhos={displayedItems} onClose={() => { setShowCollabModal(false); setEditingCollaboration(null); }} onResolve={resolveCollaboration} onSave={saveCollaboration} />}
    </div>
  );
}

function InstagramMediaLibrary({ mediaItems, trabalhos, onUpdate, onEdit, onDelete }) {
  if (mediaItems.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-10 text-center">
        <Instagram className="mx-auto mb-3 h-8 w-8 text-next-pink" />
        <h2 className="font-bold text-foreground">Nenhuma publicação sincronizada</h2>
        <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">Use “Sincronizar Instagram” para importar as publicações do perfil conectado. Depois, vincule apenas as melhores aos seus cases.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5 rounded-2xl border border-next-pink/20 bg-next-pink/5 p-4 text-sm text-foreground/65">
        <strong className="text-foreground">Curadoria do portfólio.</strong> O ranking usa as métricas disponíveis do Instagram. Vincular uma mídia a um case não publica nada: apenas organiza o conteúdo para uso no site e no SaaS.
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {mediaItems.map((media, index) => {
          const preview = media.thumbnail_url || media.media_url;
          const diagnostics = parseMediaDiagnostics(media);
          const metricViews = Number(media.views || 0);
          const metricReach = Number(media.reach || 0);
          const metricInteractions = Number(media.total_interactions || 0) || Number(media.likes || 0) + Number(media.comments || 0) + Number(media.saved || 0) + Number(media.shares || 0);
          const viewsAvailable = diagnostics.available?.views !== false;
          const reachAvailable = diagnostics.available?.reach !== false;
          return (
            <article key={media.id} className="os-portfolio-media overflow-hidden rounded-2xl border border-border bg-card">
              <div className={`relative bg-black ${media.formato === "9:16" ? "aspect-[9/12]" : "aspect-video"}`}>
                {media.tipo_midia === "video" && media.media_url && isGoogleDrivePreviewUrl(media.media_url) ? <iframe src={getGoogleDrivePreviewUrl(media.media_url)} title={`Vídeo da colaboração ${index + 1}`} allow="autoplay; fullscreen" allowFullScreen className="h-full w-full border-0" /> : media.origem === "instagram" && getInstagramEmbedUrl(media.permalink) ? <iframe src={getInstagramEmbedUrl(media.permalink)} title={`Publicação do Instagram ${index + 1}`} allow="autoplay; encrypted-media; fullscreen" allowFullScreen loading="lazy" className="h-full w-full border-0 bg-black" /> : media.tipo_midia === "video" && media.media_url ? <video src={media.media_url} poster={media.thumbnail_url || undefined} controls playsInline preload="metadata" className="h-full w-full object-contain" /> : preview ? <img src={preview} alt="Publicação do Instagram" className="h-full w-full object-cover" loading="lazy" /> : <div className="flex h-full items-center justify-center text-muted-foreground"><Instagram className="h-8 w-8" /></div>}
                <div className="absolute left-3 top-3 flex gap-2">
                  <span className="rounded-full bg-black/65 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">#{index + 1} ranking</span>
                  <span className="rounded-full bg-next-pink/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">{media.instagram_product_type || media.tipo_midia}</span>
                </div>
              </div>

              <div className="space-y-4 p-4">
                <p className="line-clamp-2 min-h-10 whitespace-pre-line text-sm leading-relaxed text-foreground/65">{media.legenda || "Publicação sem legenda."}</p>
                <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                  <Metric label="Views" value={metricViews} available={viewsAvailable} />
                  <Metric label="Alcance" value={metricReach} available={reachAvailable} />
                  <Metric label="Interações" value={metricInteractions} />
                  <Metric label="Score" value={Number(media.score_portfolio || 0)} />
                </div>
                <MediaMetricStatus media={media} />

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Vincular ao case</span>
                    <select value={media.trabalho_id || ""} onChange={(e) => {
                      const trabalho = trabalhos.find((item) => item.id === e.target.value);
                      onUpdate(media.id, { trabalho_id: e.target.value, cliente_id: trabalho?.cliente_id || "" });
                    }} className={inputClass}>
                      <option value="">Sem case</option>
                      {trabalhos.map((trabalho) => <option key={trabalho.id} value={trabalho.id}>{trabalho.nome_do_trabalho}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Formato no site</span>
                    <select value={media.formato || "auto"} onChange={(e) => onUpdate(media.id, { formato: e.target.value })} className={inputClass}>
                      {["auto", "9:16", "16:9", "4:5", "1:1", "outro"].map((format) => <option key={format} value={format}>{format}</option>)}
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                  <label className="flex items-center gap-2 text-sm text-foreground/70">
                    <input type="checkbox" checked={media.visivel_no_site === true} disabled={!media.trabalho_id} onChange={(e) => onUpdate(media.id, { visivel_no_site: e.target.checked })} className="accent-pink-500" />
                    Mostrar no site
                  </label>
                  <div className="flex items-center gap-3">
                    {media.tipo_vinculo === "colaboracao" && <button type="button" onClick={() => onEdit(media)} className="inline-flex items-center gap-1 text-xs font-semibold text-foreground/55 hover:text-foreground"><Pencil className="h-3.5 w-3.5" /> Editar</button>}
                    {media.tipo_vinculo === "colaboracao" && <button type="button" onClick={() => onDelete(media)} className="inline-flex items-center gap-1 text-xs font-semibold text-red-300/70 hover:text-red-300"><Trash2 className="h-3.5 w-3.5" /> Excluir</button>}
                    {media.permalink && <a href={media.permalink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-next-pink hover:text-next-cyan">Ver no Instagram <ExternalLink className="h-3.5 w-3.5" /></a>}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function Metric({ label, value, available = true }) {
  const formatted = available ? Number(value || 0).toLocaleString("pt-BR") : "—";
  return <div className="rounded-xl bg-secondary px-2 py-2"><div className="text-sm font-black text-foreground">{formatted}</div><div className="mt-0.5 text-[9px] uppercase tracking-wide text-muted-foreground">{label}</div></div>;
}

function parseMediaDiagnostics(media) {
  try { return JSON.parse(media?.metricas_json || "{}") || {}; } catch { return {}; }
}

function MediaMetricStatus({ media }) {
  const diagnostics = parseMediaDiagnostics(media);
  const errorEntries = Object.entries(diagnostics?.errors || {});
  const isCollab = media.tipo_vinculo === "colaboracao";
  const source = media.metricas_origem === "instagram_insights"
    ? "Instagram Insights"
    : media.metricas_origem === "instagram_public"
      ? "Dados públicos do Instagram"
      : media.metricas_origem === "publico_validado"
        ? "Métrica pública validada"
        : media.metricas_origem === "indisponivel"
          ? "Métrica indisponível"
          : "Métrica manual";
  const connectionMode = diagnostics?.connection?.mode;
  const connectionLabel = connectionMode === "next_meta_app"
    ? "Meta App da Next"
    : connectionMode === "facebook_pages"
      ? "Facebook Pages"
      : connectionMode === "instagram_login"
        ? "Instagram Login"
        : "";
  return (
    <div className={`rounded-xl border px-3 py-2 text-xs ${errorEntries.length > 0 && !isCollab ? "border-amber-500/20 bg-amber-500/5 text-amber-300" : "border-border bg-secondary/50 text-muted-foreground"}`}>
      <div className="flex items-center justify-between gap-2">
        <span>{isCollab ? `Colaboração · ${media.autor_original || "autor externo"}` : `Publicação própria${connectionLabel ? ` · ${connectionLabel}` : ""}`}</span>
        <span className="font-semibold">{source}</span>
      </div>
      {errorEntries.length > 0 && !isCollab && <p className="mt-1 line-clamp-2">Insights parciais: {errorEntries.slice(0, 2).map(([metric, message]) => `${metric}: ${message}`).join(" · ")}</p>}
    </div>
  );
}

function collaborationForm(item = {}) {
  const source = item || {};
  return {
    permalink: source.permalink || "",
    drive_url: getStoredGoogleDriveUrl(source),
    autor_original: source.autor_original || "",
    legenda: source.legenda || "",
    media_url: source.media_url || "",
    thumbnail_url: source.thumbnail_url || "",
    views: source.views ?? "",
    reach: source.reach ?? "",
    likes: source.likes ?? "",
    comments: source.comments ?? "",
    saved: source.saved ?? "",
    shares: source.shares ?? "",
    trabalho_id: source.trabalho_id || "",
    formato: source.formato || "9:16",
    instagram_media_id: source.instagram_media_id || "",
    instagram_product_type: source.instagram_product_type || "REELS",
    tipo_midia: source.tipo_midia || "video",
    metricas_origem: source.metricas_origem || "indisponivel",
    metricas_json: source.metricas_json || "",
    data_publicacao: source.data_publicacao || "",
  };
}

function CollaborationModal({ initialItem, trabalhos, onClose, onResolve, onSave }) {
  const [form, setForm] = useState(() => collaborationForm(initialItem));
  const [automaticMetrics, setAutomaticMetrics] = useState(() => initialItem?.origem === "drive" ? {} : parseMediaDiagnostics(initialItem).available || {});
  const [saving, setSaving] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [resolveMessage, setResolveMessage] = useState("");
  const lastResolvedLink = useRef("");

  const validPermalink = (value) => !String(value || "").trim() || /^https?:\/\/(www\.)?instagram\.com\/(reel|p|tv)\//i.test(String(value || "").trim());
  const validDriveLink = (value) => Boolean(getGoogleDrivePreviewUrl(value));

  const resolveLink = async (driveLink = form.drive_url.trim()) => {
    if (!validDriveLink(driveLink) || resolving) return;
    lastResolvedLink.current = driveLink;
    setResolving(true);
    setSaveError("");
    setResolveMessage("");
    try {
      const result = await onResolve({
        ...form,
        permalink: form.permalink.trim(),
        drive_url: driveLink,
      });
      const resolved = result?.item || {};
      const available = result?.connectionMode === "google_drive_public"
        ? {}
        : result?.available || parseMediaDiagnostics(resolved).available || {};
      setAutomaticMetrics(available);
      setForm((current) => {
        const next = collaborationForm({ ...current, ...resolved });
        for (const metric of ["views", "reach", "likes", "comments", "saved", "shares"]) {
          next[metric] = available[metric] === true ? Number(resolved[metric] || 0) : current[metric];
        }
        return next;
      });
      setResolveMessage(result?.resolved
        ? "Vídeo do Drive validado e pronto para reprodução. As métricas continuam disponíveis para preenchimento manual."
        : "Não foi possível preparar este vídeo do Drive.");
    } catch (error) {
      setSaveError(error?.message || "Não foi possível consultar esta publicação.");
    } finally {
      setResolving(false);
    }
  };

  useEffect(() => {
    const link = form.drive_url.trim();
    if (!validDriveLink(link) || lastResolvedLink.current === link) return undefined;
    const timer = window.setTimeout(() => resolveLink(link), 700);
    return () => window.clearTimeout(timer);
  }, [form.drive_url]);

  const save = async () => {
    if (!validDriveLink(form.drive_url)) {
      setSaveError("Informe um link público válido de arquivo do Google Drive.");
      return;
    }
    if (!validPermalink(form.permalink)) {
      setSaveError("O link do Instagram é opcional, mas precisa ser válido quando informado.");
      return;
    }
    const drivePreviewUrl = getGoogleDrivePreviewUrl(form.drive_url);
    setSaving(true);
    setSaveError("");
    const views = Number(form.views || 0);
    const reach = Number(form.reach || 0);
    const likes = Number(form.likes || 0);
    const comments = Number(form.comments || 0);
    const saved = Number(form.saved || 0);
    const shares = Number(form.shares || 0);
    const trabalho = trabalhos.find((item) => item.id === form.trabalho_id);
    const totalInteractions = likes + comments + saved + shares;
    const hasPublicMetrics = views > 0 || reach > 0 || totalInteractions > 0;
    const metricSource = hasPublicMetrics ? "manual" : "indisponivel";
    const previousDiagnostics = parseMediaDiagnostics(form);
    const manualMetrics = Object.fromEntries(["views", "reach", "likes", "comments", "saved", "shares"].map((metric) => [metric, automaticMetrics[metric] !== true && String(form[metric] ?? "").trim() !== ""]));
    const availableMetrics = Object.fromEntries(["views", "reach", "likes", "comments", "saved", "shares"].map((metric) => [metric, automaticMetrics[metric] === true || manualMetrics[metric] === true]));
    const metricDiagnostics = JSON.stringify({
      ...previousDiagnostics,
      source: metricSource,
      available: { ...previousDiagnostics.available, ...availableMetrics, total_interactions: totalInteractions > 0 },
      manual: manualMetrics,
      drive: {
        ...(previousDiagnostics.drive || {}),
        source_url: form.drive_url.trim(),
        preview_url: drivePreviewUrl,
      },
      note: Object.values(manualMetrics).some(Boolean)
        ? "Métricas desta colaboração foram informadas manualmente."
        : "Vídeo colaborativo fornecido por link público do Google Drive.",
    });
    try {
      await onSave({
        origem: "drive",
        tipo_vinculo: "colaboracao",
        metricas_origem: metricSource,
        autor_original: form.autor_original.trim(),
        instagram_media_id: form.instagram_media_id || initialItem?.instagram_media_id || "",
        instagram_product_type: form.instagram_product_type || "REELS",
        tipo_midia: form.tipo_midia || "video",
        formato: form.formato,
        permalink: form.permalink.trim(),
        drive_url: form.drive_url.trim(),
        media_url: drivePreviewUrl,
        thumbnail_url: form.thumbnail_url.trim() || getGoogleDriveThumbnailUrl(form.drive_url),
        legenda: form.legenda.trim(),
        data_publicacao: form.data_publicacao || undefined,
        username: form.autor_original.trim().replace(/^@/, ""),
        views,
        reach,
        likes,
        comments,
        saved,
        shares,
        total_interactions: totalInteractions,
        score_portfolio: Math.round((views * 0.02) + (reach * 0.04) + likes + (comments * 3) + (saved * 4) + (shares * 5)),
        trabalho_id: form.trabalho_id,
        cliente_id: trabalho?.cliente_id || initialItem?.cliente_id || "",
        visivel_no_site: initialItem?.visivel_no_site === true,
        destaque: initialItem?.destaque === true,
        ordem_exibicao: Number(initialItem?.ordem_exibicao || 0),
        metricas_json: metricDiagnostics,
        sincronizado_em: new Date().toISOString(),
      }, initialItem);
    } catch (error) {
      setSaveError(error?.message || "Não foi possível salvar esta colaboração.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={initialItem?.id ? "Editar colaboração" : "Adicionar colaboração"} className="os-modal-overlay fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="os-modal-panel max-h-[calc(100dvh-2rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(e) => e.stopPropagation()}>
        <div className="os-modal-header mb-5 flex items-center justify-between">
          <div><h2 className="text-xl font-black text-foreground">{initialItem?.id ? "Editar colaboração" : "Adicionar colaboração"}</h2><p className="mt-1 text-xs text-muted-foreground">Use um vídeo público do Google Drive e preencha as métricas manualmente. O Instagram é opcional.</p></div>
          <button onClick={onClose}><X className="h-5 w-5 text-foreground/40" /></button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="md:col-span-2">
              <Field label="Link público do vídeo no Google Drive *"><input value={form.drive_url} onChange={(e) => { lastResolvedLink.current = ""; setForm((c) => ({ ...c, drive_url: e.target.value })); }} placeholder="https://drive.google.com/file/d/.../view" className={inputClass} /></Field>
              <p className="mt-1 text-[11px] text-muted-foreground">No Drive, compartilhe o arquivo como “Qualquer pessoa com o link”.</p>
              <button type="button" onClick={() => resolveLink()} disabled={resolving || !validDriveLink(form.drive_url)} className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-next-cyan disabled:opacity-40"><RefreshCw className={`h-3.5 w-3.5 ${resolving ? "animate-spin" : ""}`} /> {resolving ? "Validando vídeo..." : "Validar vídeo do Drive"}</button>
            </div>
            <div className="md:col-span-2"><Field label="Link do Instagram (opcional)"><input value={form.permalink} onChange={(e) => setForm((c) => ({ ...c, permalink: e.target.value }))} placeholder="https://instagram.com/reel/..." className={inputClass} /></Field></div>
            <Field label="Autor original"><input value={form.autor_original} onBlur={() => resolveLink()} onChange={(e) => { lastResolvedLink.current = ""; setForm((c) => ({ ...c, autor_original: e.target.value })); }} placeholder="@vargemgrandemaranhao" className={inputClass} /></Field>
            <Field label="Vincular ao case"><select value={form.trabalho_id} onChange={(e) => setForm((c) => ({ ...c, trabalho_id: e.target.value }))} className={inputClass}><option value="">Sem case</option>{trabalhos.map((item) => <option key={item.id} value={item.id}>{item.nome_do_trabalho}</option>)}</select></Field>
            <CollaborationMetricField label="Visualizações" metric="views" form={form} setForm={setForm} automatic={automaticMetrics.views === true} />
            <CollaborationMetricField label="Alcance" metric="reach" form={form} setForm={setForm} automatic={automaticMetrics.reach === true} />
            <CollaborationMetricField label="Curtidas" metric="likes" form={form} setForm={setForm} automatic={automaticMetrics.likes === true} />
            <CollaborationMetricField label="Comentários" metric="comments" form={form} setForm={setForm} automatic={automaticMetrics.comments === true} />
            <CollaborationMetricField label="Salvos" metric="saved" form={form} setForm={setForm} automatic={automaticMetrics.saved === true} />
            <CollaborationMetricField label="Compartilhamentos" metric="shares" form={form} setForm={setForm} automatic={automaticMetrics.shares === true} />
            <Field label="Formato"><select value={form.formato} onChange={(e) => setForm((c) => ({ ...c, formato: e.target.value }))} className={inputClass}>{["9:16", "16:9", "4:5", "1:1", "auto"].map((item) => <option key={item}>{item}</option>)}</select></Field>
            <Field label="URL do player"><input value={getGoogleDrivePreviewUrl(form.drive_url)} readOnly placeholder="Gerada automaticamente pelo link do Drive" className={`${inputClass} opacity-70`} /></Field>
            <div><Field label="Thumbnail (opcional)"><input value={form.thumbnail_url} onChange={(e) => setForm((c) => ({ ...c, thumbnail_url: e.target.value }))} placeholder="Gerada automaticamente pelo Drive" className={inputClass} /></Field><p className="mt-1 text-[11px] text-muted-foreground">Se ficar vazio, a capa será gerada automaticamente pelo Drive.</p></div>
          </div>

          <div className="aspect-[9/16] overflow-hidden rounded-xl border border-border bg-black">
            {validDriveLink(form.drive_url) ? <iframe src={getGoogleDrivePreviewUrl(form.drive_url)} title="Prévia do vídeo da colaboração" allow="autoplay; fullscreen" allowFullScreen className="h-full w-full border-0" /> : form.thumbnail_url ? <img src={form.thumbnail_url} alt="Capa da colaboração" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center px-4 text-center text-xs text-muted-foreground">Cole um link público de arquivo do Google Drive para visualizar e testar o vídeo.</div>}
          </div>
        </div>

        <div className="mt-3"><Field label="Legenda"><textarea rows={5} value={form.legenda} onChange={(e) => setForm((c) => ({ ...c, legenda: e.target.value }))} className={`${inputClass} resize-none`} /></Field></div>
        {resolveMessage && <div className="mt-4 rounded-xl border border-next-cyan/20 bg-next-cyan/5 p-3 text-sm text-next-cyan">{resolveMessage}</div>}
        {saveError && <div role="alert" className="mt-4 rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-200">{saveError}</div>}
        <div className="os-modal-footer mt-6 flex justify-end gap-3"><button onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60">Cancelar</button><button onClick={save} disabled={saving || resolving || !validDriveLink(form.drive_url)} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Salvando..." : initialItem?.id ? "Salvar alterações" : "Adicionar colaboração"}</button></div>
      </div>
    </div>
  );
}

function CollaborationMetricField({ label, metric, form, setForm, automatic }) {
  return (
    <Field label={<span className="flex items-center justify-between gap-2"><span>{label}</span><span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold normal-case tracking-normal ${automatic ? "bg-green-500/10 text-green-300" : "bg-amber-500/10 text-amber-300"}`}>{automatic ? "Preenchido pela Meta" : "Preenchimento manual"}</span></span>}>
      <input type="number" min="0" inputMode="numeric" value={form[metric]} onChange={(e) => setForm((current) => ({ ...current, [metric]: e.target.value }))} placeholder={automatic ? "0" : "Informe se disponível"} className={inputClass} />
    </Field>
  );
}

function TrabalhoModal({ item, clientes, mediaItems, onClose, onSave, onFailure }) {
  const [form, setForm] = useState(item || { nome_do_trabalho: "", categoria: "", visivel_no_site: true, destaque_home: false });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [brokenCover, setBrokenCover] = useState("");
  const automaticCover = getAutomaticWorkCover(form.id, mediaItems);
  const previewCover = String(form.capa || "").trim() || automaticCover;

  const handleSave = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const payload = {
        cliente_id: String(form.cliente_id || ""),
        nome_do_trabalho: String(form.nome_do_trabalho || "").trim(),
        slug: String(form.slug || "").trim(),
        categoria: String(form.categoria || "").trim(),
        resumo: String(form.resumo || ""),
        desafio: String(form.desafio || ""),
        solucao: String(form.solucao || ""),
        servicos_prestados: String(form.servicos_prestados || ""),
        materiais_produzidos: String(form.materiais_produzidos || ""),
        resultados: String(form.resultados || ""),
        capa: previewCover,
        galeria: String(form.galeria || "").trim(),
        destaque_home: form.destaque_home === true,
        visivel_no_site: form.visivel_no_site === true,
        ordem_exibicao: Number(form.ordem_exibicao || 0),
      };
      onClose();
      const result = form.id
        ? await atualizarTrabalho(form.id, payload)
        : await criarTrabalho(payload);
      unwrapCommandResult(result);
      void onSave();
    } catch (error) {
      setSaveError(error?.message || "Não foi possível salvar o case.");
      onFailure?.();
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!form.id) return;
    const motivo = window.prompt("Motivo do arquivamento (opcional):", form.motivo_arquivamento || "");
    if (motivo === null) return;
    onClose();
    try {
      const result = await arquivarTrabalho(form.id, motivo);
      unwrapCommandResult(result);
      void onSave();
    } catch (error) {
      setSaveError(error?.message || "Não foi possível arquivar o case.");
      onFailure?.();
    }
  };

  const handleRestore = async () => {
    if (!form.id || !window.confirm("Restaurar este trabalho?")) return;
    onClose();
    try {
      const result = await restaurarTrabalho(form.id);
      unwrapCommandResult(result);
      void onSave();
    } catch (error) {
      setSaveError(error?.message || "Não foi possível restaurar o case.");
      onFailure?.();
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="os-modal-panel bg-card border border-border rounded-2xl p-6 w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="os-modal-header flex items-center justify-between mb-6">
          <h2 className="text-xl font-black text-foreground">{form.id ? "Editar trabalho" : "Novo trabalho"}</h2>
          <button onClick={onClose}><X className="w-5 h-5 text-foreground/40" /></button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Nome do trabalho *"><input value={form.nome_do_trabalho || ""} onChange={(e) => setForm((c) => ({ ...c, nome_do_trabalho: e.target.value }))} className={inputClass} /></Field>
          <Field label="Cliente">
            <select value={form.cliente_id || ""} onChange={(e) => setForm((c) => ({ ...c, cliente_id: e.target.value }))} className={inputClass}>
              <option value="">Selecionar...</option>
              {clientes.map((cl) => <option key={cl.id} value={cl.id}>{cl.nome}</option>)}
            </select>
          </Field>
          <Field label="Categoria"><input value={form.categoria || ""} onChange={(e) => setForm((c) => ({ ...c, categoria: e.target.value }))} className={inputClass} /></Field>
          <Field label="Slug"><input value={form.slug || ""} onChange={(e) => setForm((c) => ({ ...c, slug: e.target.value }))} className={inputClass} /></Field>
          <div className="md:col-span-2 grid gap-3 sm:grid-cols-[minmax(0,1fr)_150px]">
            <div className="space-y-3 min-w-0">
              <Field label="Capa (URL)">
                <input value={form.capa || ""} onChange={(e) => setForm((c) => ({ ...c, capa: e.target.value }))} placeholder="Preenchida automaticamente a partir de uma mídia vinculada" className={inputClass} />
              </Field>
              <div className="rounded-xl border border-border bg-secondary/50 p-3">
                <p className="mb-2 text-xs font-semibold text-foreground/80">Miniatura automática do case</p>
                <input aria-label="Link da capa gerada automaticamente" value={automaticCover} readOnly placeholder="Vincule uma mídia visível no site para gerar a capa" className={`${inputClass} text-xs opacity-75`} />
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <button type="button" disabled={!automaticCover} onClick={() => setForm((current) => ({ ...current, capa: automaticCover }))} className="text-xs font-semibold text-next-cyan disabled:opacity-40">Usar miniatura do vídeo</button>
                  {automaticCover && <span className="text-[11px] text-muted-foreground">O link utiliza a miniatura estável quando disponível.</span>}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">Sem URL personalizada, o link automático será aplicado ao salvar. Para trocar a capa, cole uma URL de imagem no campo acima. A mídia precisa estar vinculada a este case e marcada como visível no site.</p>
              </div>
            </div>
            <div className="relative aspect-[4/5] overflow-hidden rounded-xl border border-border bg-black">
              {previewCover && brokenCover !== previewCover
                ? <img src={previewCover} alt="Prévia da capa do trabalho" className="h-full w-full object-cover" onError={() => setBrokenCover(previewCover)} />
                : <div className="flex h-full items-center justify-center p-3 text-center text-xs text-muted-foreground">{previewCover ? "A capa não está acessível. Confira a URL ou use outra miniatura." : "Prévia da capa aparecerá aqui após vincular um vídeo ou informar uma imagem."}</div>}
            </div>
          </div>
          <Field label="Galeria (URLs separadas por vírgula)"><input value={form.galeria || ""} onChange={(e) => setForm((c) => ({ ...c, galeria: e.target.value }))} className={inputClass} /></Field>
        </div>
        <div className="space-y-3 mt-3">
          {[["Resumo", "resumo"], ["Desafio", "desafio"], ["Solução", "solucao"], ["Serviços prestados", "servicos_prestados"], ["Materiais produzidos", "materiais_produzidos"], ["Resultados", "resultados"]].map(([label, field]) => (
            <Field key={field} label={label}>
              <textarea rows={3} value={form[field] || ""} onChange={(e) => setForm((c) => ({ ...c, [field]: e.target.value }))} className={`${inputClass} resize-none`} />
            </Field>
          ))}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <Field label="Ordem exibição"><input type="number" value={form.ordem_exibicao || 0} onChange={(e) => setForm((c) => ({ ...c, ordem_exibicao: e.target.value }))} className={inputClass} /></Field>
            <label className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground/70"><input type="checkbox" checked={!!form.visivel_no_site} onChange={(e) => setForm((c) => ({ ...c, visivel_no_site: e.target.checked }))} className="accent-pink-500" /> Visível no site</label>
            <label className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground/70"><input type="checkbox" checked={!!form.destaque_home} onChange={(e) => setForm((c) => ({ ...c, destaque_home: e.target.checked }))} className="accent-pink-500" /> Destaque na home</label>
          </div>
        </div>
        {saveError && <div role="alert" className="mt-4 rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-200">{saveError}</div>}
        <div className="os-modal-footer flex items-center justify-between mt-6 gap-3">
          <div>{form.id && (form.arquivado === true
            ? <button onClick={handleRestore} className="text-sm text-next-cyan hover:text-next-cyan/80 transition-colors">Restaurar trabalho</button>
            : <button onClick={handleArchive} className="text-sm text-amber-400 hover:text-amber-300 transition-colors">Arquivar trabalho</button>)}</div>
          <div className="flex gap-3">
            <button onClick={onClose} className="bg-secondary border border-border text-foreground/60 px-4 py-2.5 rounded-xl text-sm">Cancelar</button>
            <button onClick={handleSave} disabled={saving || !form.nome_do_trabalho} className="bg-next-pink text-white font-semibold px-4 py-2.5 rounded-xl text-sm disabled:opacity-50">{saving ? "Salvando..." : "Salvar"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-muted-foreground text-xs uppercase tracking-widest block mb-1">{label}</span>
      {children}
    </label>
  );
}

const inputClass = "w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-next-pink/50 placeholder:text-muted-foreground";