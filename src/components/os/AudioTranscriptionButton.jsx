import { useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";
import { base44 } from "@/api/base44Client";

export function AudioTranscriptionButton({ onTranscribed }) {
  const recorder = useRef(null); const chunks = useRef([]); const [state, setState] = useState("idle");
  const cancel = () => { recorder.current?.stop(); chunks.current = []; setState("idle"); };
  const start = async () => {
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); const media = new MediaRecorder(stream); recorder.current = media; chunks.current = []; media.ondataavailable = (event) => chunks.current.push(event.data); media.onstop = async () => { stream.getTracks().forEach((track) => track.stop()); if (!chunks.current.length) return; setState("processing"); try { const audio = new File([new Blob(chunks.current, { type: media.mimeType || "audio/webm" })], "audio.webm", { type: media.mimeType || "audio/webm" }); const result = await base44.functions.invoke("transcribeAudio", { audio }); if (result?.text) onTranscribed(result.text); setState("idle"); } catch { setState("error"); } }; media.start(); setState("recording"); } catch { setState("error"); }
  };
  if (state === "recording") return <div className="flex items-center gap-1"><button type="button" onClick={() => recorder.current?.stop()} className="rounded-lg bg-red-500 p-2 text-white" aria-label="Parar gravação"><Square className="h-4 w-4" /></button><button type="button" onClick={cancel} className="rounded-lg border p-2" aria-label="Cancelar gravação"><X className="h-4 w-4" /></button></div>;
  return <button type="button" onClick={start} disabled={state === "processing"} className="rounded-lg border border-border bg-secondary p-2 text-foreground" aria-label="Gravar áudio"><Mic className="h-4 w-4" /></button>;
}
