import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invokeAI: vi.fn() }));
vi.mock("@/services/ai/nextosAIClient", () => ({ invokeNextosAI: mocks.invokeAI }));
vi.mock("@/components/os/AudioTranscriptionButton", () => ({ AudioTranscriptionButton: () => <button type="button">Transcrever áudio</button> }));
import { OrganizarBriefingIAModal } from "./OrganizarBriefingIAModal";

const cycle = { id: "cycle-gilielton", mes_referencia: "2026-10", nome_ciclo: "Ciclo outubro" };
const client = { id: "client-gilielton", nome: "Gilielton Sousa Silva" };
const answer = "1. Quero mostrar os iPhones novos.\n2. iPhones e Androids a preço de banana.\n3. Memória, bateria, câmera e garantia.\n4. Mostrar o aparelho funcionando.\n5. Não falar mal dos concorrentes.";
const aiResult = {
  resumo_cliente: "Foco em aparelhos e funcionalidades",
  objetivos_mes: "Apresentar aparelhos",
  temas_prioritarios: "iPhones e Androids",
  ofertas_campanhas: "",
  sinais_publico: "Dúvidas de memória, bateria e garantia",
  provas_diferenciais: "Aparelho funcionando",
  referencias: "",
  restricoes: "Evitar falar mal dos concorrentes",
  estrategia_mes: "Alternar demonstração e conexão",
  pautas_sugeridas: "1. Sua bateria dura? — Autoridade — Responde dúvida real",
  observacoes: "",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invokeAI.mockResolvedValue(aiResult);
});

describe("fluxo de coleta e briefing mensal", () => {
  it("reutiliza resposta da tarefa e gera a pauta sem pedir colagem ou um segundo clique", async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(<OrganizarBriefingIAModal open mode="monthly" cliente={client} ciclo={cycle}
      initialText={answer} autoGenerateOnOpen onSave={onSave} onClose={onClose} />);

    await waitFor(() => expect(mocks.invokeAI).toHaveBeenCalledTimes(1));
    const [operation, payload] = mocks.invokeAI.mock.calls[0];
    expect(operation).toBe("organizar-briefing-mensal");
    expect(payload.prompt).toContain(answer);
    expect(payload.prompt).toContain("Gilielton Sousa Silva");
    await waitFor(() => expect(screen.getByRole("button", { name: /Salvar na tarefa/i })).toBeTruthy());
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Salvar na tarefa/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].pautasSugeridas).toBe(aiResult.pautas_sugeridas);
    expect(onSave.mock.calls[0][0].briefingFormatado).toContain(aiResult.resumo_cliente);
  });

  it("sem autoGenerate mantém edição manual e só chama IA ao clicar", async () => {
    render(<OrganizarBriefingIAModal open mode="monthly" cliente={client} ciclo={cycle}
      initialText={answer} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(mocks.invokeAI).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText(/Cole aqui a resposta/).value).toBe(answer);
    fireEvent.click(screen.getByRole("button", { name: /Criar briefing estratégico/i }));
    await waitFor(() => expect(mocks.invokeAI).toHaveBeenCalledTimes(1));
  });

  it("não dispara duas gerações ao re-renderizar durante a chamada e não salva automaticamente", async () => {
    let resolveGeneration;
    mocks.invokeAI.mockImplementation(() => new Promise((resolve) => { resolveGeneration = resolve; }));
    const onSave = vi.fn();
    const props = { open: true, mode: "monthly", cliente: client, ciclo: cycle, initialText: answer,
      autoGenerateOnOpen: true, onSave, onClose: vi.fn() };
    const view = render(<OrganizarBriefingIAModal {...props} />);
    await waitFor(() => expect(mocks.invokeAI).toHaveBeenCalledTimes(1));
    view.rerender(<OrganizarBriefingIAModal {...props} />);
    expect(mocks.invokeAI).toHaveBeenCalledTimes(1);
    await act(async () => resolveGeneration(aiResult));
    await waitFor(() => expect(screen.getByRole("button", { name: /Salvar na tarefa/i })).toBeTruthy());
    expect(onSave).not.toHaveBeenCalled();
  });

  it("abrir novamente usa a nova resposta sem recuperar texto de outro cliente", async () => {
    const props = { mode: "monthly", onSave: vi.fn(), onClose: vi.fn(), autoGenerateOnOpen: true };
    const view = render(<OrganizarBriefingIAModal {...props} open cliente={client} ciclo={cycle} initialText={answer} />);
    await waitFor(() => expect(mocks.invokeAI).toHaveBeenCalledTimes(1));
    view.rerender(<OrganizarBriefingIAModal {...props} open={false} cliente={client} ciclo={cycle} initialText={answer} />);
    const another = { id: "client-other", nome: "Cliente novo" };
    view.rerender(<OrganizarBriefingIAModal {...props} open cliente={another} ciclo={{ id: "cycle-other", mes_referencia: "2026-11" }}
      initialText="Resposta inteiramente diferente" />);
    await waitFor(() => expect(mocks.invokeAI).toHaveBeenCalledTimes(2));
    expect(mocks.invokeAI.mock.calls[1][1].prompt).toContain("Resposta inteiramente diferente");
    expect(mocks.invokeAI.mock.calls[1][1].prompt).not.toContain(answer);
  });
});
