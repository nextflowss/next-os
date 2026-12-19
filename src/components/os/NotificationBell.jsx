import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, CalendarClock, Check, CheckCircle2, FileCheck2, FileText, MessageSquareText, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

function iconFor(type) {
  if (type === "agenda") return CalendarClock;
  if (type.includes("ajuste")) return MessageSquareText;
  if (type.includes("entregavel")) return FileCheck2;
  if (type.includes("contrato")) return FileText;
  return CheckCircle2;
}

function relativeDate(value) {
  const parsed = Date.parse(String(value || ""));
  if (!Number.isFinite(parsed)) return "";

  const elapsedMs = Math.max(0, Date.now() - parsed);
  const minutes = Math.floor(elapsedMs / 60000);
  if (minutes < 1) return "Agora";
  if (minutes < 60) return `Há ${minutes}min`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Há ${hours}h`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `Há ${days}d`;

  const months = Math.floor(days / 30);
  if (months < 12) return `Há ${months}m`;

  const years = Math.floor(months / 12);
  return `Há ${years}a`;
}

const NOTIFICATION_CACHE_KEY = "nextos:notification-snapshot:v1";
let notificationSnapshotCache = null;

function cachedNotificationSnapshot() {
  if (notificationSnapshotCache) return notificationSnapshotCache;
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(NOTIFICATION_CACHE_KEY) || "null");
    if (!parsed || !Array.isArray(parsed.items)) return null;
    notificationSnapshotCache = {
      items: parsed.items,
      unreadCount: Number(parsed.unreadCount || 0),
      savedAt: Number(parsed.savedAt || 0),
    };
    return notificationSnapshotCache;
  } catch {
    return null;
  }
}

function saveNotificationSnapshot(items, unreadCount) {
  const snapshot = { items, unreadCount: Number(unreadCount || 0), savedAt: Date.now() };
  notificationSnapshotCache = snapshot;
  if (typeof window !== "undefined") {
    try { window.sessionStorage.setItem(NOTIFICATION_CACHE_KEY, JSON.stringify(snapshot)); } catch { /* cache opcional */ }
  }
}

export default function NotificationBell({ mobile = false }) {
  const navigate = useNavigate();
  const containerRef = useRef(null);
  const panelRef = useRef(null);
  const requestRef = useRef(0);
  const emptyResponsesRef = useRef(0);
  const initialSnapshotRef = useRef(cachedNotificationSnapshot());
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(() => initialSnapshotRef.current?.items || []);
  const [unreadCount, setUnreadCount] = useState(() => Number(initialSnapshotRef.current?.unreadCount || 0));
  const [loading, setLoading] = useState(false);
  const itemsRef = useRef(items);
  const unreadCountRef = useRef(unreadCount);

  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => { unreadCountRef.current = unreadCount; }, [unreadCount]);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    try {
      const result = await invokeNextOSBackendFunction("manageNotifications", { operation: "list" });
      if (requestId !== requestRef.current || !Array.isArray(result?.items)) return;

      const nextItems = result.items;
      const nextUnreadCount = Number(result?.unreadCount || 0);

      // Uma resposta vazia isolada não deve apagar a lista que o usuário já tinha na tela.
      // Isso evita o "some e depois volta" quando duas cargas concorrem ou uma consulta oscila no mobile.
      if (!nextItems.length && itemsRef.current.length) {
        emptyResponsesRef.current += 1;
        if (emptyResponsesRef.current < 2) return;
      } else {
        emptyResponsesRef.current = 0;
      }

      itemsRef.current = nextItems;
      unreadCountRef.current = nextUnreadCount;
      setItems(nextItems);
      setUnreadCount(nextUnreadCount);
      saveNotificationSnapshot(nextItems, nextUnreadCount);
    } catch {
      // Mantém o último snapshot válido; notificações nunca devem piscar para vazio por falha de rede.
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      requestRef.current += 1;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      const clickedBell = containerRef.current?.contains(event.target);
      const clickedPanel = panelRef.current?.contains(event.target);
      if (!clickedBell && !clickedPanel) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const unreadKeys = useMemo(() => items.filter((item) => !item.read).map((item) => item.key), [items]);

  const markRead = async (item) => {
    if (!item?.read) {
      const nextItems = itemsRef.current.map((candidate) => candidate.key === item.key ? { ...candidate, read: true } : candidate);
      const nextUnreadCount = Math.max(0, unreadCountRef.current - 1);
      itemsRef.current = nextItems;
      unreadCountRef.current = nextUnreadCount;
      setItems(nextItems);
      setUnreadCount(nextUnreadCount);
      saveNotificationSnapshot(nextItems, nextUnreadCount);
      void invokeNextOSBackendFunction("manageNotifications", { operation: "mark_read", key: item.key }).catch(() => undefined);
    }
    setOpen(false);
    if (item?.route) navigate(item.route);
  };

  const markAll = async () => {
    if (!unreadKeys.length) return;
    const nextItems = itemsRef.current.map((item) => ({ ...item, read: true }));
    itemsRef.current = nextItems;
    unreadCountRef.current = 0;
    setItems(nextItems);
    setUnreadCount(0);
    saveNotificationSnapshot(nextItems, 0);
    await invokeNextOSBackendFunction("manageNotifications", { operation: "mark_all_read", keys: unreadKeys }).catch(() => undefined);
  };

  return (
    <div ref={containerRef} className="relative">
      <button type="button" onClick={() => { setOpen((value) => !value); if (!open) { setLoading(true); void load().finally(() => setLoading(false)); } }}
        aria-label={unreadCount ? `Notificações, ${unreadCount} não lidas` : "Notificações"}
        className={`relative flex ${mobile ? "h-10 w-10" : "h-8 w-8"} items-center justify-center bg-transparent p-0 text-foreground/70 transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/50`}>
        <Bell className={mobile ? "h-6 w-6" : "h-5 w-5"} />
        {unreadCount > 0 ? <span className={`absolute flex items-center justify-center rounded-full bg-next-pink font-black text-white ${mobile ? "-right-1 -top-1 min-h-5 min-w-5 px-1 text-[9px]" : "-right-1.5 -top-1.5 min-h-[18px] min-w-[18px] px-1 text-[8px]"}`}>{unreadCount > 99 ? "99+" : unreadCount}</span> : null}
      </button>

      {open ? (() => {
        const panel = (
          <div ref={panelRef} className={`fixed overflow-hidden rounded-2xl border border-border bg-card shadow-2xl ${mobile ? "os-mobile-notification-panel left-3 right-3 top-[calc(var(--os-mobile-topbar-offset)+0.5rem)] z-[400] max-h-[calc(100dvh-var(--os-mobile-topbar-offset)-1rem)]" : "bottom-4 left-[17rem] z-[200] w-[390px] max-h-[min(72vh,560px)]"}`}>
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div><p className="text-sm font-black">Notificações</p><p className="text-[10px] text-muted-foreground">{unreadCount ? `${unreadCount} não lidas` : "Tudo em dia"}</p></div>
              <div className="flex items-center gap-1">
                {unreadCount ? <button type="button" onClick={() => void markAll()} className="rounded-lg px-2 py-1 text-[10px] font-bold text-next-cyan hover:bg-next-cyan/10"><Check className="mr-1 inline h-3 w-3" />Marcar lidas</button> : null}
                <button type="button" onClick={() => setOpen(false)} aria-label="Fechar notificações" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button>
              </div>
            </div>
            <div className={`overflow-y-auto ${mobile ? "os-mobile-notification-scroll max-h-[calc(100dvh-var(--os-mobile-topbar-offset)-5rem)]" : "max-h-[min(64vh,500px)]"}`}>
              {loading && !items.length ? <p className="p-4 text-sm text-muted-foreground">Carregando...</p> : null}
              {!loading && !items.length ? <div className="p-6 text-center"><Bell className="mx-auto h-5 w-5 text-muted-foreground" /><p className="mt-2 text-sm font-semibold">Nenhuma notificação agora</p></div> : null}
              {items.map((item) => {
                const Icon = iconFor(String(item.type || ""));
                return <button key={item.key} type="button" onClick={() => void markRead(item)} className={`flex w-full gap-3 border-b border-border/60 px-4 py-3 text-left transition last:border-b-0 hover:bg-foreground/[0.035] ${item.read ? "opacity-65" : "bg-next-pink/[0.035]"}`}>
                  <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${item.priority === "alta" ? "bg-amber-400/10 text-amber-300" : "bg-next-cyan/10 text-next-cyan"}`}><Icon className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1"><span className="flex items-start justify-between gap-2"><strong className="text-xs text-foreground">{item.title}</strong>{!item.read ? <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-next-pink" /> : null}</span><span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{item.message}</span><span className="mt-1.5 block text-[9px] font-semibold tracking-wide text-muted-foreground/70">{relativeDate(item.createdAt)}</span></span>
                </button>;
              })}
            </div>
          </div>
        );

        return mobile && typeof document !== "undefined"
          ? createPortal(panel, document.body)
          : panel;
      })() : null}
    </div>
  );
}
