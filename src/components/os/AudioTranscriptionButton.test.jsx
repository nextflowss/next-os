import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const base44Mocks = vi.hoisted(() => ({
  transcribeAudioFile: vi.fn(),
  persistAudio: vi.fn(),
  persistEvent: vi.fn(),
}));

vi.mock("@/api/base44Client", () => ({
  base44: {
    entities: {
      Audio: { create: base44Mocks.persistAudio },
      EventoSistema: { create: base44Mocks.persistEvent },
    },
  },
}));

vi.mock("@/services/ai/nextosAIClient", () => ({
  transcribeAudioFile: base44Mocks.transcribeAudioFile,
}));

import { AudioTranscriptionButton, selectAudioMimeType } from "./AudioTranscriptionButton";

class FakeMediaRecorder {
  static instances = [];
  static supported = new Set(["audio/mp4"]);
  static isTypeSupported(type) {
    return FakeMediaRecorder.supported.has(type);
  }

  constructor(stream, options = {}) {
    this.stream = stream;
    this.mimeType = options.mimeType || "";
    this.state = "inactive";
    this.ondataavailable = null;
    this.onstop = null;
    this.start = vi.fn(() => { this.state = "recording"; });
    this.stop = vi.fn(() => {
      if (this.state !== "recording") return;
      this.state = "inactive";
      this.onstop?.();
    });
    FakeMediaRecorder.instances.push(this);
  }

  emit(content = "audio", type = this.mimeType || "audio/mp4") {
    this.ondataavailable?.({ data: new Blob([content], { type }) });
  }
}

function mediaStream(trackCount = 1) {
  const tracks = Array.from({ length: trackCount }, () => ({ stop: vi.fn() }));
  return { stream: { getTracks: () => tracks }, tracks };
}

function installMedia({ trackCount = 1, getUserMedia } = {}) {
  const { stream, tracks } = mediaStream(trackCount);
  const permission = getUserMedia || vi.fn().mockResolvedValue(stream);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: permission },
  });
  Object.defineProperty(globalThis, "MediaRecorder", {
    configurable: true,
    writable: true,
    value: FakeMediaRecorder,
  });
  return { stream, tracks, getUserMedia: permission };
}

async function startRecording() {
  fireEvent.click(screen.getByRole("button", { name: "Gravar áudio" }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText(/Gravando 0:00/)).toBeTruthy();
  return FakeMediaRecorder.instances.at(-1);
}

async function finishSuccessfulRecording(text = "texto transcrito") {
  const recorder = await startRecording();
  recorder.emit();
  fireEvent.click(screen.getByRole("button", { name: "Parar gravação" }));
  await waitFor(() => expect(base44Mocks.transcribeAudioFile).toHaveBeenCalledTimes(1));
  return recorder;
}

describe("selectAudioMimeType", () => {
  it("seleciona audio/mp4 no Safari/iPhone", () => {
    const safariRecorder = { isTypeSupported: (type) => type === "audio/mp4" };
    expect(selectAudioMimeType(safariRecorder)).toBe("audio/mp4");
  });

  it("faz fallback para WebM", () => {
    const webmRecorder = { isTypeSupported: (type) => type === "audio/webm;codecs=opus" };
    expect(selectAudioMimeType(webmRecorder)).toBe("audio/webm;codecs=opus");
  });

  it("faz fallback para Ogg", () => {
    const oggRecorder = { isTypeSupported: (type) => type === "audio/ogg" };
    expect(selectAudioMimeType(oggRecorder)).toBe("audio/ogg");
  });
});

describe("AudioTranscriptionButton", () => {
  beforeEach(() => {
    FakeMediaRecorder.instances = [];
    FakeMediaRecorder.supported = new Set(["audio/mp4"]);
    base44Mocks.transcribeAudioFile.mockReset().mockResolvedValue("texto transcrito");
    base44Mocks.persistAudio.mockReset();
    base44Mocks.persistEvent.mockReset();
    window.localStorage.clear();
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: undefined,
    });
    installMedia();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("informa navegador sem mediaDevices sem pedir permissão", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Gravar áudio" }));

    expect(await screen.findByText("Gravação de áudio não suportada neste navegador.")).toBeTruthy();
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it("informa navegador sem MediaRecorder", async () => {
    const getUserMedia = navigator.mediaDevices.getUserMedia;
    Object.defineProperty(globalThis, "MediaRecorder", { configurable: true, value: undefined });
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Gravar áudio" }));

    expect(await screen.findByText("Gravação de áudio não suportada neste navegador.")).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("trata permissão negada e solicita acesso somente ao iniciar", async () => {
    const permissionError = new DOMException("negado pelo usuário", "NotAllowedError");
    const getUserMedia = vi.fn().mockRejectedValue(permissionError);
    installMedia({ getUserMedia });
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);

    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Gravar áudio" }));

    expect(await screen.findByText(/Permissão do microfone negada/)).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
  });

  it("não abre o microfone quando o navegador informa permissão bloqueada", async () => {
    const { getUserMedia } = installMedia();
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: { query: vi.fn().mockResolvedValue({ state: "denied" }) },
    });
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Gravar áudio" }));

    expect(await screen.findByText(/O microfone está bloqueado para este site/)).toBeTruthy();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("lembra localmente que o microfone já foi autorizado após iniciar gravação", async () => {
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);

    await startRecording();

    expect(window.localStorage.getItem("nextos_microphone_granted_v1")).toBe("1");
  });

  it("inicia, mostra duração e bloqueia outra gravação enquanto grava", async () => {
    vi.useFakeTimers();
    const { getUserMedia } = installMedia();
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);

    const recorder = await startRecording();
    expect(recorder.start).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Gravar áudio" })).toBeNull();

    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByText("Gravando 0:01")).toBeTruthy();
    expect(FakeMediaRecorder.instances).toHaveLength(1);
  });

  it("para, transcreve, usa extensão coerente e libera todas as tracks", async () => {
    const onTranscribed = vi.fn();
    const { tracks } = installMedia({ trackCount: 2 });
    render(<AudioTranscriptionButton onTranscribed={onTranscribed} />);

    const recorder = await finishSuccessfulRecording();
    await waitFor(() => expect(onTranscribed).toHaveBeenCalledWith("texto transcrito"));

    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(base44Mocks.transcribeAudioFile).toHaveBeenCalledWith(expect.any(File));
    const submittedFile = base44Mocks.transcribeAudioFile.mock.calls[0][0];
    expect(submittedFile.type).toBe("audio/mp4");
    expect(submittedFile.name).toBe("audio.m4a");
    expect(tracks.every((track) => track.stop.mock.calls.length === 1)).toBe(true);
  });

  it("cancela sem transcrever e encerra as tracks", async () => {
    const onTranscribed = vi.fn();
    const { tracks } = installMedia({ trackCount: 2 });
    render(<AudioTranscriptionButton onTranscribed={onTranscribed} />);
    const recorder = await startRecording();
    recorder.emit();

    fireEvent.click(screen.getByRole("button", { name: "Cancelar gravação" }));

    expect(base44Mocks.transcribeAudioFile).not.toHaveBeenCalled();
    expect(onTranscribed).not.toHaveBeenCalled();
    expect(tracks.every((track) => track.stop.mock.calls.length === 1)).toBe(true);
    expect(screen.getByRole("button", { name: "Gravar áudio" })).toBeTruthy();
  });

  it("rejeita gravação vazia", async () => {
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);
    await startRecording();

    fireEvent.click(screen.getByRole("button", { name: "Parar gravação" }));

    expect(await screen.findByText("A gravação está vazia.")).toBeTruthy();
    expect(base44Mocks.transcribeAudioFile).not.toHaveBeenCalled();
  });

  it("para automaticamente ao atingir dois minutos", async () => {
    vi.useFakeTimers();
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);
    const recorder = await startRecording();

    act(() => vi.advanceTimersByTime(120_000));

    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Gravando/)).toBeNull();
  });

  it("mostra somente indicador girando enquanto aguarda a Function", async () => {
    let resolveInvoke;
    base44Mocks.transcribeAudioFile.mockImplementation(() => new Promise((resolve) => { resolveInvoke = resolve; }));
    const onTranscribed = vi.fn();
    render(<AudioTranscriptionButton onTranscribed={onTranscribed} />);
    const recorder = await startRecording();
    recorder.emit();

    fireEvent.click(screen.getByRole("button", { name: "Parar gravação" }));
    expect(screen.queryByText("Transcrevendo…")).toBeNull();
    expect(screen.getByRole("button", { name: "Gravar áudio" }).querySelector(".animate-spin")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gravar áudio" }).disabled).toBe(true);

    await act(async () => resolveInvoke("final"));
    await waitFor(() => expect(onTranscribed).toHaveBeenCalledWith("final"));
  });

  it("anexa ao texto existente e não envia automaticamente", async () => {
    const send = vi.fn();
    function Harness() {
      const [text, setText] = useState("Texto já digitado");
      return <>
        <textarea aria-label="Mensagem" value={text} onChange={(event) => setText(event.target.value)} />
        <AudioTranscriptionButton onTranscribed={(transcription) =>
          setText((current) => current ? `${current}\n${transcription}` : transcription)} />
        <button type="button" onClick={send}>Enviar</button>
      </>;
    }
    render(<Harness />);

    await finishSuccessfulRecording("texto transcrito");

    await waitFor(() => expect(screen.getByLabelText("Mensagem").value).toBe("Texto já digitado\ntexto transcrito"));
    expect(send).not.toHaveBeenCalled();
  });

  it("mostra erro sanitizado retornado pelo cliente", async () => {
    base44Mocks.transcribeAudioFile.mockRejectedValue(new Error("A solicitação demorou mais que o esperado."));
    render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);

    await finishSuccessfulRecording();

    expect(await screen.findByText("A solicitação demorou mais que o esperado.")).toBeTruthy();
  });

  it("permite tentar gravar novamente após erro", async () => {
    base44Mocks.transcribeAudioFile
      .mockRejectedValueOnce(new Error("Muitas solicitações foram enviadas. Aguarde e tente novamente."))
      .mockResolvedValueOnce("segunda tentativa");
    const onTranscribed = vi.fn();
    render(<AudioTranscriptionButton onTranscribed={onTranscribed} />);

    const first = await startRecording();
    first.emit();
    fireEvent.click(screen.getByRole("button", { name: "Parar gravação" }));
    expect(await screen.findByText("Muitas solicitações foram enviadas. Aguarde e tente novamente.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Tentar gravar novamente" }));
    await act(async () => { await Promise.resolve(); });
    const second = FakeMediaRecorder.instances.at(-1);
    second.emit();
    fireEvent.click(screen.getByRole("button", { name: "Parar gravação" }));

    await waitFor(() => expect(onTranscribed).toHaveBeenCalledWith("segunda tentativa"));
    expect(base44Mocks.transcribeAudioFile).toHaveBeenCalledTimes(2);
  });

  it("faz cleanup no unmount sem transcrever", async () => {
    const { tracks } = installMedia({ trackCount: 2 });
    const view = render(<AudioTranscriptionButton onTranscribed={vi.fn()} />);
    const recorder = await startRecording();
    recorder.emit();

    view.unmount();

    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(tracks.every((track) => track.stop.mock.calls.length === 1)).toBe(true);
    expect(base44Mocks.transcribeAudioFile).not.toHaveBeenCalled();
  });

  it("não persiste áudio nem registra transcrição em EventoSistema", async () => {
    const onTranscribed = vi.fn();
    render(<AudioTranscriptionButton onTranscribed={onTranscribed} />);

    await finishSuccessfulRecording();
    await waitFor(() => expect(onTranscribed).toHaveBeenCalled());

    expect(base44Mocks.persistAudio).not.toHaveBeenCalled();
    expect(base44Mocks.persistEvent).not.toHaveBeenCalled();
  });
});
