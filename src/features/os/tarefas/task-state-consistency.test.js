import { describe, expect, it } from "vitest";
import { changedTaskFields, nativeProjectTaskIntent, mergeTaskRead, rowsAfterRead, taskEditablePayload } from "./task-state-consistency";
import { agendaPatchFromTask } from "../../../../base44/shared/agenda-task-state";

const oldTask = { id: "task", titulo: "Editar", status: "pendente", responsavel_id: "old", updated_date: "2026-10-13T10:00:00" };

describe("consistencia de leituras e edicoes", () => {
  it("preserva a lista se uma leitura falha temporariamente", () => {
    const rows = [oldTask];
    expect(rowsAfterRead(rows, { status: "rejected", reason: { status: 503 } })).toBe(rows);
  });
  it("limpa dados quando o acesso foi negado", () => {
    expect(rowsAfterRead([oldTask], { status: "rejected", reason: { status: 403 } })).toEqual([]);
  });
  it("aceita lista vazia realmente confirmada pelo servidor", () => {
    expect(rowsAfterRead([oldTask], { status: "fulfilled", value: [] })).toEqual([]);
  });
  it("nao substitui alteracao pendente por uma leitura atrasada", () => {
    const pending = { ...oldTask, status: "em_andamento" };
    expect(mergeTaskRead([pending], [oldTask], new Set(["task"]))).toEqual([pending]);
    expect(mergeTaskRead([pending], [], new Set(["task"]))).toEqual([pending]);
  });
  it("preserva um registro confirmado mais recente", () => {
    const newer = { ...oldTask, responsavel_id: "new", updated_date: "2026-10-13T10:00:01" };
    expect(mergeTaskRead([newer], [oldTask])).toEqual([newer]);
  });
  it("campos vazios legados nao fazem uma troca de responsavel reenviar status", () => {
    const initial = { ...oldTask, descricao: null, checklist: null, orcamento: null, responsaveis_ids: ["old"] };
    const edited = { ...initial, descricao: "", checklist: "", orcamento: "", responsavel_id: "new", responsaveis_ids: ["new"] };
    expect(changedTaskFields(initial, edited)).toEqual({ responsavel_id: "new", responsaveis_ids: ["new"] });
  });
  it("edicao de descricao nao inclui status nem responsavel antigo", () => {
    expect(changedTaskFields(oldTask, { ...oldTask, descricao: "Novo texto" })).toEqual({ descricao: "Novo texto" });
  });
  it("nao inclui metadados de banco nem valor financeiro vazio", () => {
    const payload = taskEditablePayload({ ...oldTask, empresa_id: "tenant", orcamento: null });
    expect(payload).not.toHaveProperty("id");
    expect(payload).not.toHaveProperty("empresa_id");
    expect(payload).not.toHaveProperty("updated_date");
    expect(payload.orcamento).toBeUndefined();
    expect(changedTaskFields(oldTask, oldTask)).toEqual({});
  });
});

describe("regra real usada pelo backend da agenda", () => {
  const event = { status: "agendado", data: "2026-10-13", responsavel_id: "owner" };
  it.each(["Agendar gravação", "Agendar publicações"])("concluir %s nao confirma a realizacao", (titulo) => {
    expect(agendaPatchFromTask({ titulo, tipo: titulo.includes("publica") ? "publicacao" : "gravacao", status: "concluida", responsavel_id: "owner" }, event, "2026-10-13")).toEqual({});
  });
  it("o início ou a conclusão da gravação efetiva confirma evento de hoje/passado", () => {
    expect(agendaPatchFromTask({ titulo: "Gravar materiais", tipo: "gravacao", status: "em_andamento", responsavel_id: "owner" }, event, "2026-10-13")).toEqual({ status: "realizado" });
    expect(agendaPatchFromTask({ titulo: "Gravar materiais", tipo: "gravacao", status: "concluida", responsavel_id: "owner" }, event, "2026-10-14")).toEqual({ status: "realizado" });
  });
  it("nao realiza agendamento futuro nem reabre evento cancelado", () => {
    const task = { titulo: "Gravar materiais", tipo: "gravacao", status: "concluida" };
    expect(agendaPatchFromTask(task, event, "2026-10-12")).toEqual({});
    expect(agendaPatchFromTask(task, { ...event, status: "cancelado" }, "2026-10-14")).toEqual({});
  });
  it("sincroniza o responsavel sem alterar o status do agendamento", () => {
    expect(agendaPatchFromTask({ titulo: "Agendar gravação", tipo: "gravacao", status: "concluida", responsavel_id: "new" }, event, "2026-10-14")).toEqual({ responsavel_id: "new" });
  });
  it("nao modifica compromissos arquivados", () => {
    expect(agendaPatchFromTask({ status: "cancelada" }, { ...event, arquivado: true }, "2026-10-14")).toEqual({});
  });
});

describe("identidade do salvamento nativo de tarefa pendente em projeto", () => {
  const context = { userId: "user", empresaId: "tenant", profileId: "profile",
    task: { projeto_id: "project", status: "pendente" }, data: { descricao: "Notas", prazo: "2026-12-21" } };
  it("reusa o comando na mesma intenção, mesmo se a resposta se perder", () => {
    const first = nativeProjectTaskIntent(null, context, () => "persistiu-1");
    const retry = nativeProjectTaskIntent(first, { ...context, data: { prazo: "2026-12-21", descricao: "Notas", campo: undefined } }, () => "nao-usado");
    expect(retry).toBe(first);
    const edit = { ...context, id: "task" };
    expect(nativeProjectTaskIntent(first, edit, () => "edicao-1").command.commandId).toBe("edicao-1");
  });
  it("não reutiliza comando após mudar dados, usuário, empresa ou perfil", () => {
    const first = nativeProjectTaskIntent(null, context, () => "uma-intencao");
    for (const change of [{ userId: "outro" }, { empresaId: "outra" }, { profileId: "outro" },
      { data: { ...context.data, descricao: "Outras notas" } }]) {
      expect(nativeProjectTaskIntent(first, { ...context, ...change }, () => "nova-intencao").command.commandId).toBe("nova-intencao");
    }
    expect(() => nativeProjectTaskIntent(first, { ...context, profileId: "" })).toThrow(/sessão de trabalho/);
  });
  it("não mexe em status, dependências, ciclos e entregáveis", () => {
    for (const task of [{ status: "concluida" }, { ciclo_mensal_id: "cycle" }, { peca_conteudo_id: "piece" }, { template_tarefa_id: "template" }]) {
      expect(nativeProjectTaskIntent(null, { ...context, task: { ...context.task, ...task } })).toBeNull();
    }
    expect(nativeProjectTaskIntent(null, { ...context, data: { dependencias: ["blocker"] } })).toBeNull();
    for (const data of [{ status: "concluida" }, { responsavel_id: "new" }, { projeto_id: "different" }, { comentario_ia: "novo" }]) {
      expect(nativeProjectTaskIntent(null, { ...context, id: "task", data })).toBeNull();
    }
  });
});
