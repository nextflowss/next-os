import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ command: vi.fn(), create: vi.fn(), recalc: vi.fn(), error: vi.fn(), success: vi.fn() }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: { command: mocks.command } }));
vi.mock("@/commands/producao/tarefa.commands", () => ({ criarTarefa: mocks.create }));
vi.mock("@/services/producao/production-state.service", () => ({ productionStateService: { recalculateCycle: mocks.recalc } }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: mocks.success, warning: vi.fn() } }));
vi.mock("@/components/os/ResponsibleUserSelect", () => ({ ResponsibleUserSelect: ({ value, onChange }) =>
  <select aria-label="Responsavel" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Selecionar</option><option value="owner">Owner</option></select>,
}));
import { AgendaTaskModal } from "./TaskAgenda";

const task = { id: "task", titulo: "Agendar gravação", tipo: "gravacao", ciclo_mensal_id: "cycle", cliente_id: "client", responsavel_id: "old", status: "pendente", prazo: "2026-10-31" };
const event = { id: "agenda", titulo: "Gravação", tipo: "gravacao", data: "2026-10-14", hora_inicio: "09:00", status: "agendado", tarefa_id: "task", ciclo_mensal_id: "cycle", responsavel_id: "old" };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.recalc.mockResolvedValue({ ok: true });
  mocks.command.mockResolvedValue({ ...event, local: "Novo local" });
  mocks.create.mockImplementation(async (data) => ({ success: true, data: { ...data, id: "new-task" }, meta: {} }));
});

describe("salvamento real do modal de agenda", () => {
  it("envia somente o campo editado sem reenviar status e responsavel antigos", async () => {
    const onSaved = vi.fn();
    render(<AgendaTaskModal open task={task} event={event} onClose={vi.fn()} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText(/Local \/ endereço/), { target: { value: "Novo local" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mocks.command).toHaveBeenCalledWith("Agenda", "update", {
      id: "agenda", data: { local: "Novo local" }, commandId: expect.stringMatching(/^agenda:/),
    });
    expect(onSaved.mock.calls[0][0].task).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("aguarda confirmacao, bloqueia clique duplo e nao mostra sucesso antecipado", async () => {
    let resolveWrite;
    mocks.command.mockImplementation(() => new Promise((resolve) => { resolveWrite = resolve; }));
    const onClose = vi.fn();
    render(<AgendaTaskModal open task={task} event={event} onClose={onClose} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Local \/ endereço/), { target: { value: "Novo local" } });
    const button = screen.getByRole("button", { name: "Salvar alterações" });
    fireEvent.click(button); fireEvent.click(button);
    expect(mocks.command).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
    await act(async () => resolveWrite({ ...event, local: "Novo local" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("falha mantem o formulario e repete a mesma chave da intencao", async () => {
    mocks.command.mockRejectedValueOnce(new Error("Falha temporaria"));
    const onClose = vi.fn();
    render(<AgendaTaskModal open task={task} event={event} onClose={onClose} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Local \/ endereço/), { target: { value: "Novo local" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Local \/ endereço/).value).toBe("Novo local");
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mocks.command.mock.calls[1][2].commandId).toBe(mocks.command.mock.calls[0][2].commandId);
  });
  it("nao duplica a tarefa avulsa quando apenas o agendamento falhou", async () => {
    mocks.command.mockRejectedValueOnce(new Error("Falha na agenda"));
    const onClose = vi.fn();
    const { container } = render(<AgendaTaskModal open onClose={onClose} onSaved={vi.fn()}
      cliente={{ id: "client", nome: "Cliente" }} clientes={[{ id: "client", nome: "Cliente" }]}
      ciclos={[{ id: "cycle", nome_ciclo: "Outubro", cliente_id: "client" }]} />);
    fireEvent.change(screen.getByLabelText(/^Ciclo$/), { target: { value: "cycle" } });
    fireEvent.change(screen.getByLabelText("Responsavel"), { target: { value: "owner" } });
    fireEvent.change(container.querySelector('input[type="date"]'), { target: { value: "2026-10-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa e agendar" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa e agendar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.command.mock.calls[1][2].data.tarefa_id).toBe("new-task");
    expect(mocks.command.mock.calls[1][2].commandId).toBe(mocks.command.mock.calls[0][2].commandId);
  });
});

it("salva somente um compromisso interno, sem tarefa ou efeitos externos", async () => {
  mocks.command.mockRejectedValueOnce(new Error("Sem resposta"));
  const onClose = vi.fn(), onSaved = vi.fn();
  render(<AgendaTaskModal open onClose={onClose} onSaved={onSaved}
    manualAgenda={{ projectId: "project", profileId: "owner" }}
    projetos={[{ id: "project", cliente_id: "client", nome_projeto: "Projeto QA" }]} />);
  expect(screen.queryByRole("button", { name: "Criar tarefa e agendar" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Reunião de equipe" } });
  fireEvent.change(screen.getByLabelText("Data"), { target: { value: "2026-12-28" } });
  const submit=screen.getByRole("button", { name: "Salvar compromisso" });
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.error).toHaveBeenCalled());
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.recalc).not.toHaveBeenCalled();
  expect(mocks.command).toHaveBeenCalledTimes(2);
  expect(mocks.command.mock.calls[1]).toEqual(mocks.command.mock.calls[0]);
  expect(mocks.command.mock.calls[0]).toEqual(["Agenda", "create", {
    commandId: expect.stringMatching(/^agenda-local:/),
    data: expect.objectContaining({ titulo: "Reunião de equipe", cliente_id: "client", responsavel_id: "owner",
      projeto_id: "project", ciclo_mensal_id: "", tarefa_id: "", status: "agendado", tipo: "reuniao" }),
  }]);
  expect(onSaved.mock.calls[0][0].task).toBeNull();
});

const internalProject = (id, client, name) => ({ id, cliente_id: client, nome_projeto: name });
const visibleInternal = internalProject("visible", "linked-client", "Projeto visível");
const internalPrimary = internalProject("primary", "primary-client", "Projeto inicial");
const internalAuthorization = { projectId: "primary", projectIds: ["primary", "visible"], profileId: "owner" };

function fillInternalAgenda() {
  fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Reunião interna QA" } });
  fireEvent.change(screen.getByLabelText("Data"), { target: { value: "2026-12-28" } });
  return screen.getByRole("button", { name: "Salvar compromisso" });
}

it("usa o único projeto autorizado que chegou após a leitura, sem habilitar outros", async () => {
  const props = { open: true, internalOnly: true, manualAgenda: internalAuthorization, onClose: vi.fn(), onSaved: vi.fn() };
  const { rerender } = render(<AgendaTaskModal {...props} />);
  const submit = fillInternalAgenda();
  expect(submit.disabled).toBe(true);
  rerender(<AgendaTaskModal {...props} projetos={[visibleInternal, internalProject("other", "other-client", "Não autorizado")]} />);
  expect(screen.queryByText(/Não autorizado/)).toBeNull();
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1));
  expect(mocks.command).toHaveBeenCalledExactlyOnceWith("Agenda", "create", {
    commandId: expect.stringMatching(/^agenda-local:/),
    data: expect.objectContaining({ projeto_id: "visible", cliente_id: "linked-client", responsavel_id: "owner" }),
  });
  expect(mocks.create).not.toHaveBeenCalled();
});

it("não muda silenciosamente o destino escolhido quando a autorização muda", async () => {
  const props = { open: true, internalOnly: true, manualAgenda: internalAuthorization, projetos: [internalPrimary, visibleInternal], onClose: vi.fn(), onSaved: vi.fn() };
  const { rerender } = render(<AgendaTaskModal {...props} />);
  const submit = fillInternalAgenda();
  // Select a project explicitly; the refreshed grant keeps only the default.
  fireEvent.change(screen.getByLabelText("Projeto"), { target: { value: "visible" } });
  rerender(<AgendaTaskModal {...props} manualAgenda={{ projectId: "primary", profileId: "owner" }} />);
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  expect(mocks.command).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Projeto"), { target: { value: "primary" } });
  fireEvent.click(submit);
  await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1));
  expect(mocks.command.mock.calls[0][2].data).toMatchObject({ projeto_id: "primary", cliente_id: "primary-client" });
  expect(mocks.create).not.toHaveBeenCalled();
});

it("não cai na criação de tarefa após revogação nem troca o titular do formulário", async () => {
  const props = { open: true, internalOnly: true, manualAgenda: internalAuthorization, projetos: [internalPrimary], onClose: vi.fn() };
  const { rerender } = render(<AgendaTaskModal {...props} />);
  const submit = fillInternalAgenda();
  expect(submit.disabled).toBe(false);
  rerender(<AgendaTaskModal {...props} manualAgenda={null} />);
  expect(submit.disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Criar tarefa e agendar" })).toBeNull();
  rerender(<AgendaTaskModal {...props} manualAgenda={{ ...internalAuthorization, profileId: "another-owner" }} />);
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  expect(mocks.command).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});
