import { describe, it } from "vitest";
import { areTaskCompletionReferencesReady, getTaskCompletionRequirements } from "../../../services/producao/task-completion-rules.js";
import assert from "node:assert/strict";
import { summarizeTaskProgress, taskProgressState } from "./task-progress.js";

const done = { status: "concluida" };
const valid = { referencesReady: () => true, hasEvidence: () => true };

describe("progresso das etapas do ciclo", () => {
  it("exclui canceladas e arquivadas sem contar como concluídas", () => {
    assert.deepEqual(summarizeTaskProgress([done, {status:"cancelada"}, {...done, arquivado:true}], t=>taskProgressState(t, valid)),
      {total:1,completed:1,checking:0,needsReview:0,percent:100});
  });
  it("contabiliza conclusão manual confirmada sem inventar evidências", () => {
    const manual = { status:"concluida", status_manual_ativo:true };
    assert.equal(taskProgressState(manual), "completed");
    assert.equal(taskProgressState(manual, {pending:true}), "checking");
    assert.equal(taskProgressState({...manual,status:"pendente"}), "open");
    assert.equal(taskProgressState({...manual,status:"cancelada"}), "excluded");
    assert.equal(summarizeTaskProgress([manual, {status:"pendente"}], t=>taskProgressState(t)).percent,50);
  });
  it("não confirma conclusão sem todas as leituras necessárias", () => {
    assert.equal(taskProgressState(done, { ...valid, referencesReady: () => false, hasEvidence: () => { throw Error("não consultar"); }}), "checking");
  });
  it("não confirma o estado otimista antes do retorno do servidor", () => {
    assert.equal(taskProgressState(done, { ...valid, pending:true }), "checking");
  });
  it("não confunde início de tarefa com conclusão", () => {
    assert.equal(taskProgressState({ status:"em_andamento", concluida:true }, valid), "open");
    assert.equal(taskProgressState({ status:"pendente" }, valid), "open");
  });
  it("sinaliza registros concluídos sem evidência, sem escrever no registro", () => {
    const row = Object.freeze({ ...done });
    assert.equal(taskProgressState(row, { ...valid, hasEvidence: () => false }), "needs-review");
    assert.equal(row.status, "concluida");
  });
  it("um único estado deixa o total do ciclo coerente com as etapas", () => {
    const needsReview = { ...done, id:"published" }, recorded = { ...done, id:"filmed" }, future = {status:"pendente",id:"edit"};
    const stateFor = t => taskProgressState(t, { ...valid, hasEvidence: () => t.id !== "published" });
    const groups = [[recorded], [needsReview, future]];
    const totals = groups.map(rows=>summarizeTaskProgress(rows,stateFor));
    const all = summarizeTaskProgress(groups.flat(),stateFor);
    assert.equal(all.completed, totals.reduce((v,x)=>v+x.completed,0));
    assert.equal(all.needsReview,1);
    assert.equal(all.percent,33);
  });
  it("não mostra 100% com uma tarefa ativa faltando, mesmo por arredondamento", () => {
    const rows = [...Array(400).fill(done), {status:"pendente"}];
    assert.equal(summarizeTaskProgress(rows, t=>taskProgressState(t,valid)).percent,99);
  });
  it("não declara 100% para uma etapa sem tarefas ativas", () => {
    const out = summarizeTaskProgress([{status:"cancelada"}], t=>taskProgressState(t, valid));
    assert.equal(out.total,0);assert.equal(out.percent,0);
  });
});
describe("regras operacionais reais, com registros fictícios", () => {
  function state(task, { readiness = {Tarefa:true,CicloMensal:true,Agenda:true,PecaConteudo:true}, ...data } = {}) {
    return taskProgressState(task, {
      referencesReady: () => areTaskCompletionReferencesReady(task, readiness),
      hasEvidence: () => getTaskCompletionRequirements({ task, ...data }).ready,
    });
  }
  const cycleTask = { ...done, id:"t1", ciclo_mensal_id:"c1", ordem:1 };
  it("briefing salvo confirma, mas deixar vazio não confirma", () => {
    const task = { ...cycleTask, tipo:"briefing" };
    assert.equal(state(task), "needs-review");
    assert.equal(state(task, {cycle:{briefing_mensal:"Briefing confirmado com objetivo e pauta"}}), "completed");
  });
  it("roteiro externo continua permitido, sem obrigar upload ao Drive", () => {
    assert.equal(state({ ...cycleTask, tipo:"roteiro" }), "completed");
  });
  it("não conta agendamento cancelado nem confirma sem leitura da agenda", () => {
    const task = { ...cycleTask, tipo:"gravacao", titulo:"Agendar gravação" };
    assert.equal(state(task, { agenda:[{tipo:"gravacao",tarefa_id:"t1",status:"cancelado"}] }), "needs-review");
    assert.equal(state(task, { readiness:{Tarefa:true,CicloMensal:true} }), "checking");
    assert.equal(state(task, { agenda:[{tipo:"gravacao",tarefa_id:"t1",status:"confirmado"}] }), "completed");
  });
  it("arquivo final e publicação têm evidências distintas", () => {
    const piece = {ciclo_mensal_id:"c1",tipo_de_peca:"reels",link_do_arquivo:"https://example.com/ficticio"};
    assert.equal(state({ ...cycleTask, tipo:"edicao" }, {pieces:[piece]}), "completed");
    const task = { ...cycleTask, tipo:"publicacao",titulo:"Agendar publicação" };
    assert.equal(state(task,{pieces:[piece]}), "needs-review");
    assert.equal(state(task,{pieces:[{...piece,data_publicacao_prevista:"2026-12-19"}]}), "completed");
    assert.equal(piece.publicado, undefined);
  });
});
