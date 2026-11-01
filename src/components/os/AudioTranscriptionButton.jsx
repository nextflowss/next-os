import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, X } from "lucide-react";
import { transcribeAudioFile } from "@/services/ai/nextosAIClient";

const MAX_SECONDS = 120;
const MIME_TYPES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg"];
const EXTENSIONS = { "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg" };
const MICROPHONE_GRANT_KEY = "nextos_microphone_granted_v1";

export function selectAudioMimeType(MediaRecorderImpl = globalThis.MediaRecorder) { return MIME_TYPES.find((mime) => MediaRecorderImpl?.isTypeSupported?.(mime)) || ""; }

function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/i.test(navigator.userAgent || "")
    || (navigator.platform === "MacIntel" && Number(navigator.maxTouchPoints || 0) > 1);
}

function isStandalone() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  return /** @type {Navigator & { standalone?: boolean }} */ (navigator).standalone === true || window.matchMedia?.("(display-mode: standalone)")?.matches === true;
}

function rememberedMicrophoneGrant() {
  try { return window.localStorage.getItem(MICROPHONE_GRANT_KEY) === "1"; } catch { return false; }
}

function rememberMicrophoneGrant() {
  try { window.localStorage.setItem(MICROPHONE_GRANT_KEY, "1"); } catch {}
}

export async function getMicrophonePermissionState() {
  try {
    const status = await navigator.permissions?.query?.({ name: "microphone" });
    return status?.state || "unknown";
  } catch {
    return "unknown";
  }
}

function permissionHelp() {
  if (isIOS()) {
    const appHint = isStandalone()
      ? "Se ainda aparecer, abra o Safari uma vez para alterar a permissão do site."
      : "Depois, prefira abrir o Next OS pelo ícone da Tela de Início.";
    return `No iPhone: abra nextflowss.com no Safari, toque no Menu da Página > Mais > Microfone > Permitir. ${appHint}`;
  }
  return "Libere o microfone nas permissões deste site e marque a opção de permitir sempre, quando disponível.";
}

function errorMessage(error) {
  if (error?.name === "NotAllowedError") {
    return rememberedMicrophoneGrant()
      ? `O navegador voltou a pedir acesso ao microfone. ${permissionHelp()}`
      : `Permissão do microfone negada. ${permissionHelp()}`;
  }
  if (error?.name === "NotSupportedError") return "Gravação de áudio não suportada neste navegador.";
  return error?.message || "Não foi possível transcrever este áudio.";
}
export function AudioTranscriptionButton({ onTranscribed, disabled = false, compact = false }) {
  const recorderRef = useRef(null), streamRef = useRef(null), chunksRef = useRef([]), cancelledRef = useRef(false), timerRef = useRef(null);
  const wakeLockRef = useRef(null);
  const [state, setState] = useState("idle"); const [seconds, setSeconds] = useState(0); const [message, setMessage] = useState("");
  const release = () => { if (timerRef.current) clearInterval(timerRef.current); timerRef.current = null; void wakeLockRef.current?.release?.().catch?.(() => {}); wakeLockRef.current = null; streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; recorderRef.current = null; chunksRef.current = []; };
  const keepScreenAwake = async () => {
    try { if (navigator.wakeLock?.request && document.visibilityState !== "hidden") wakeLockRef.current = await navigator.wakeLock.request("screen"); } catch { /* Safari can decline wake locks. */ }
  };
  useEffect(() => () => { cancelledRef.current = true; try { recorderRef.current?.stop(); } catch {} release(); }, []);
  const stop = () => { if (recorderRef.current?.state === "recording") recorderRef.current.stop(); };
  const cancel = () => { cancelledRef.current = true; stop(); release(); setSeconds(0); setState("idle"); };
  const start = async () => {
    if (disabled || !["idle", "error"].includes(state)) return;
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) { setState("error"); setMessage("Gravação de áudio não suportada neste navegador."); return; }
    try {
      cancelledRef.current = false;
      const permissionState = await getMicrophonePermissionState();
      if (permissionState === "denied") {
        setState("error");
        setMessage(`O microfone está bloqueado para este site. ${permissionHelp()}`);
        return;
      }
      const repeatedSafariPrompt = permissionState === "prompt" && rememberedMicrophoneGrant() && isIOS();
      setMessage(repeatedSafariPrompt ? `O Safari está configurado como “Perguntar”. ${permissionHelp()}` : "");
      setState("starting");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      rememberMicrophoneGrant();
      streamRef.current = stream;
      const mimeType = selectAudioMimeType(); const media = new MediaRecorder(stream, mimeType ? { mimeType } : undefined); recorderRef.current = media; chunksRef.current = [];
      media.ondataavailable = (event) => { if (event.data?.size) chunksRef.current.push(event.data); };
      media.onstop = async () => {
        const chunks = chunksRef.current; const actualMime = media.mimeType || mimeType || "audio/mp4"; release();
        if (cancelledRef.current) return;
        if (!chunks.length) { setState("error"); setMessage("A gravação está vazia."); return; }
        setState("transcribing");
        try { const base = actualMime.split(";")[0]; const file = new File([new Blob(chunks, { type: base })], `audio.${EXTENSIONS[base] || "m4a"}`, { type: base }); const text = await transcribeAudioFile(file); onTranscribed(text); setState("idle"); setSeconds(0); } catch (error) { setState("error"); setMessage(errorMessage(error)); }
      };
      media.start(); void keepScreenAwake(); setState("recording"); setSeconds(0); timerRef.current = setInterval(() => setSeconds((current) => { if (current + 1 >= MAX_SECONDS) { stop(); return MAX_SECONDS; } return current + 1; }), 1000);
    } catch (error) { release(); setState("error"); setMessage(errorMessage(error)); }
  };
  if (state === "recording") return <div className={`os-ai-audio-control os-ai-audio-control--recording flex items-center gap-1 ${compact ? "rounded-full bg-red-500/10 px-1.5 py-1" : ""}`}><span className={`${compact ? "px-1 text-[10px]" : "text-xs"} text-red-400`}>Gravando {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span><button type="button" onClick={stop} className={`${compact ? "h-8 w-8 rounded-full" : "rounded-lg p-2"} flex items-center justify-center bg-red-500 text-white`} aria-label="Parar gravação"><Square className="h-3.5 w-3.5" /></button><button type="button" onClick={cancel} className={`${compact ? "h-8 w-8 rounded-full border-0 bg-transparent" : "rounded-lg border p-2"} flex items-center justify-center text-foreground/70`} aria-label="Cancelar gravação"><X className="h-3.5 w-3.5" /></button></div>;
  return <div className="os-ai-audio-control flex min-w-0 items-center gap-1"><button type="button" onClick={start} disabled={disabled || ["starting", "transcribing"].includes(state)} className={`os-ai-audio-button flex items-center justify-center text-foreground transition disabled:opacity-50 ${compact ? "h-9 w-9 rounded-full border-0 bg-transparent hover:bg-foreground/5" : "h-11 w-11 rounded-xl border border-border bg-secondary"}`} aria-label={state === "error" ? "Tentar gravar novamente" : "Gravar áudio"}>{state === "transcribing" || state === "starting" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}</button>{state === "starting" && <span className={`${compact ? "max-w-36 text-[10px]" : "max-w-64 text-xs"} text-muted-foreground`}>{message || "Abrindo microfone…"}</span>}{state === "error" && <span className={`${compact ? "max-w-40 text-[10px]" : "max-w-64 text-xs"} text-red-400`}>{message}</span>}</div>;
}
