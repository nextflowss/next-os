import { useEffect, useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";
import { transcribeAudioFile } from "@/services/ai/nextosAIClient";

const MAX_SECONDS = 120;
const MIME_TYPES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg"];
const EXTENSIONS = { "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg" };
export function selectAudioMimeType(MediaRecorderImpl = globalThis.MediaRecorder) { return MIME_TYPES.find((mime) => MediaRecorderImpl?.isTypeSupported?.(mime)) || ""; }
function errorMessage(error) {
  if (error?.name === "NotAllowedError") return "Permissão do microfone negada.";
  if (error?.name === "NotSupportedError") return "Gravação de áudio não suportada neste navegador.";
  return error?.message || "Não foi possível transcrever este áudio.";
}
export function AudioTranscriptionButton({ onTranscribed, disabled = false }) {
  const recorderRef = useRef(null), streamRef = useRef(null), chunksRef = useRef([]), cancelledRef = useRef(false), timerRef = useRef(null);
  const [state, setState] = useState("idle"); const [seconds, setSeconds] = useState(0); const [message, setMessage] = useState("");
  const release = () => { if (timerRef.current) clearInterval(timerRef.current); timerRef.current = null; streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; recorderRef.current = null; chunksRef.current = []; };
  useEffect(() => () => { cancelledRef.current = true; try { recorderRef.current?.stop(); } catch {} release(); }, []);
  const stop = () => { if (recorderRef.current?.state === "recording") recorderRef.current.stop(); };
  const cancel = () => { cancelledRef.current = true; stop(); release(); setSeconds(0); setState("idle"); };
  const start = async () => {
    if (disabled || !["idle", "error"].includes(state)) return;
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) { setState("error"); setMessage("Gravação de áudio não suportada neste navegador."); return; }
    try {
      cancelledRef.current = false; setMessage(""); setState("starting"); const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); streamRef.current = stream;
      const mimeType = selectAudioMimeType(); const media = new MediaRecorder(stream, mimeType ? { mimeType } : undefined); recorderRef.current = media; chunksRef.current = [];
      media.ondataavailable = (event) => { if (event.data?.size) chunksRef.current.push(event.data); };
      media.onstop = async () => {
        const chunks = chunksRef.current; const actualMime = media.mimeType || mimeType || "audio/mp4"; release();
        if (cancelledRef.current) return;
        if (!chunks.length) { setState("error"); setMessage("A gravação está vazia."); return; }
        setState("transcribing");
        try { const base = actualMime.split(";")[0]; const file = new File([new Blob(chunks, { type: base })], `audio.${EXTENSIONS[base] || "m4a"}`, { type: base }); const text = await transcribeAudioFile(file); onTranscribed(text); setState("idle"); setSeconds(0); } catch (error) { setState("error"); setMessage(errorMessage(error)); }
      };
      media.start(); setState("recording"); setSeconds(0); timerRef.current = setInterval(() => setSeconds((current) => { if (current + 1 >= MAX_SECONDS) { stop(); return MAX_SECONDS; } return current + 1; }), 1000);
    } catch (error) { release(); setState("error"); setMessage(errorMessage(error)); }
  };
  if (state === "recording") return <div className="os-ai-audio-control os-ai-audio-control--recording flex items-center gap-1"><span className="text-xs text-red-400">Gravando {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span><button type="button" onClick={stop} className="rounded-lg bg-red-500 p-2 text-white" aria-label="Parar gravação"><Square className="h-4 w-4" /></button><button type="button" onClick={cancel} className="rounded-lg border p-2" aria-label="Cancelar gravação"><X className="h-4 w-4" /></button></div>;
  return <div className="os-ai-audio-control flex items-center gap-1"><button type="button" onClick={start} disabled={disabled || ["starting", "transcribing"].includes(state)} className="os-ai-audio-button flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-secondary text-foreground disabled:opacity-50" aria-label={state === "error" ? "Tentar gravar novamente" : "Gravar áudio"}><Mic className="h-4 w-4" /></button>{state === "starting" && <span className="text-xs text-muted-foreground">Abrindo microfone…</span>}{state === "transcribing" && <span className="text-xs text-muted-foreground">Transcrevendo…</span>}{state === "error" && <span className="max-w-48 text-xs text-red-400">{message}</span>}</div>;
}
