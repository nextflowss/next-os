// @ts-nocheck
import { useState } from "react";
import { base44 } from "@/api/base44Client";
import { X, Bot, RefreshCw, Save, CheckCircle2, AlertCircle, Info } from "lucide-react";

export function RevisarTarefaIAModal({ open, onClose, tarefa, onSave }) {
  const [step, setStep] = useState("idle"); // idle | loading | result
  const [result, setResult] = useState(null);
  const [confirmingSave, setConfirmingSave] = useState(false);

  if (!open) return null;

  const handleRevisar = async () => {
    setStep("loading");
    setConfirmingSave(false);
    try {
      const res = await base44.integrations.Core.InvokeLLM({
        prompt: `Você é um gerente de projetos experiente em agências digitais.

Analise a tarefa abaixo e avalie se está clara o suficiente para a equipe executar sem precisar perguntar nada.

DADOS DA TAREFA:
- Título: ${tarefa.titulo || "não informado"}
- Tipo: ${tarefa.tipo || "não informado"}
- Produto: ${tarefa.produto || "não informado"}
- Responsável: ${tarefa.responsavel || "não informado"}
- Prazo: ${tarefa.prazo || "não informado"}
- Prioridade: ${tarefa.prioridade || "não informado"}
- Status: ${tarefa.status || "não informado"}
- Descrição: ${tarefa.descricao || "não informado"}
- Checklist atual: ${tarefa.checklist || "não informado"}

Analise com base nos critérios: cliente, objetivo, descrição clara, prazo, responsável, formato da entrega, referência, CTA (quando for conteúdo), material necessário, prioridade e status correto.

Retorne APENAS o JSON com esta estrutura exata:`,
        model: "gpt_5_5",
        response_json_schema: {
          type: "object",
          properties: {
            resumo: { type: "string" },
            pontos_claros: { type: "array", items: { type: "string" } },
            pontos_faltando: { type: "array", items: { type: "string" } },
            descricao_melhorada: { type: "string" },
            checklist_execucao: { type: "string" },
            prioridade_sugerida: { type: "string", enum: ["baixa", "normal", "alta", "urgente"] },
            nota_clareza: { type: "number" },
          },
        },
      });
      setResult(res);
      setStep("result");
    } catch (err) {
      window.alert("Erro ao revisar: " + (err?.message || "tente novamente."));
      setStep("idle");
    }
  };

  const handleSave = () => {
    if (!result) return;
    onSave({
      descricaoMelhorada: result.descricao_melhorada,
      checklist: result.checklist_execucao,
      prioridade: result.prioridade_sugerida,
    });
    onClose();
    setStep("idle");
    setResult(null);
    setConfirmingSave(false);
  };

  const handleClose = () => {
    onClose();
    setStep("idle");
    setResult(null);
    setConfirmingSave(false);
  };

  const nota = result?.nota_clareza ?? 0;
  const notaColor = nota >= 7 ? "text-green-400" : nota >= 4 ? "text-yellow-400" : "text-red-400";
  const notaBg = nota >= 7 ? "bg-green-500/10 border-green-500/20" : nota >= 4 ? "bg-yellow-500/10 border-yellow-500/20" : "bg-red-500/10 border-red-500/20";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-next-cyan" />
            <h2 className="text-lg font-black text-foreground">Revisar tarefa com IA</h2>
          </div>
          <button onClick={handleClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">

          {/* Tarefa resumo */}
          <div className="rounded-xl border border-border bg-secondary p-3 text-xs space-y-1">
            <p className="font-semibold text-foreground">{tarefa.titulo || "Sem título"}</p>
            <p className="text-muted-foreground">
              {[tarefa.tipo, tarefa.responsavel, tarefa.prazo].filter(Boolean).join(" · ") || "Sem detalhes"}
            </p>
          </div>

          {step === "idle" && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <Bot className="h-10 w-10 text-next-cyan/40" />
              <p className="text-sm text-muted-foreground">
                A IA vai analisar se esta tarefa está clara o suficiente para a equipe executar sem dúvidas.
              </p>
            </div>
          )}

          {step === "loading" && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <RefreshCw className="h-8 w-8 animate-spin text-next-cyan" />
              <p className="text-sm text-muted-foreground">Analisando a tarefa...</p>
            </div>
          )}

          {step === "result" && result && (
            <div className="space-y-4">
              {/* Nota de clareza */}
              <div className={`flex items-center justify-between rounded-xl border px-4 py-3 ${notaBg}`}>
                <span className="text-sm font-semibold text-foreground">Clareza da tarefa</span>
                <span className={`text-2xl font-black ${notaColor}`}>{nota}<span className="text-base font-normal text-muted-foreground">/10</span></span>
              </div>

              {/* Resumo */}
              <Section icon={<Info className="h-4 w-4 text-next-cyan" />} title="Resumo">
                <p className="text-sm text-foreground/80">{result.resumo}</p>
              </Section>

              {/* Pontos claros */}
              {result.pontos_claros?.length > 0 && (
                <Section icon={<CheckCircle2 className="h-4 w-4 text-green-400" />} title="Pontos claros">
                  <ul className="space-y-1">
                    {result.pontos_claros.map((p, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-foreground/80">
                        <span className="mt-0.5 text-green-400">✓</span> {p}
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              {/* Pontos faltando */}
              {result.pontos_faltando?.length > 0 && (
                <Section icon={<AlertCircle className="h-4 w-4 text-yellow-400" />} title="O que está faltando">
                  <ul className="space-y-1">
                    {result.pontos_faltando.map((p, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-foreground/80">
                        <span className="mt-0.5 text-yellow-400">!</span> {p}
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              {/* Prioridade sugerida */}
              <Section icon={<Bot className="h-4 w-4 text-next-purple" />} title="Prioridade sugerida">
                <span className={`inline-block rounded-full border px-3 py-1 text-xs font-semibold capitalize ${
                  result.prioridade_sugerida === "urgente" ? "border-red-500/20 bg-red-500/10 text-red-400" :
                  result.prioridade_sugerida === "alta"    ? "border-yellow-500/20 bg-yellow-500/10 text-yellow-400" :
                  result.prioridade_sugerida === "baixa"   ? "border-border text-muted-foreground" :
                  "border-next-cyan/20 bg-next-cyan/10 text-next-cyan"
                }`}>
                  {result.prioridade_sugerida || "normal"}
                </span>
              </Section>

              {/* Descrição melhorada */}
              <Section icon={<Bot className="h-4 w-4 text-next-pink" />} title="Descrição melhorada">
                <p className="whitespace-pre-wrap text-sm text-foreground/80">{result.descricao_melhorada}</p>
              </Section>

              {/* Checklist */}
              {result.checklist_execucao && (
                <Section icon={<CheckCircle2 className="h-4 w-4 text-next-cyan" />} title="Checklist de execução">
                  <p className="whitespace-pre-wrap text-sm text-foreground/80">{result.checklist_execucao}</p>
                </Section>
              )}

              {/* Confirmação de salvar */}
              {confirmingSave && (
                <div className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 p-4 space-y-2">
                  <p className="text-sm font-semibold text-yellow-400">Confirmar substituição?</p>
                  <p className="text-xs text-muted-foreground">
                    Isso vai sobrescrever a descrição atual, o checklist e a prioridade da tarefa. Essa ação não pode ser desfeita.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setConfirmingSave(false)}
                      className="rounded-xl border border-border bg-secondary px-3 py-1.5 text-xs text-foreground/60"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      className="rounded-xl bg-green-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-500/90"
                    >
                      Confirmar e salvar
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
          <button onClick={handleClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60">
            Fechar
          </button>
          <div className="flex gap-2">
            {step === "result" && !confirmingSave && (
              <>
                <button
                  type="button"
                  onClick={() => void handleRevisar()}
                  className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground hover:opacity-80"
                >
                  <RefreshCw className="h-4 w-4" /> Reanalisar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingSave(true)}
                  className="flex items-center gap-2 rounded-xl bg-green-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-green-500/90"
                >
                  <Save className="h-4 w-4" /> Salvar melhorias
                </button>
              </>
            )}
            {step !== "result" && (
              <button
                type="button"
                onClick={() => void handleRevisar()}
                disabled={step === "loading"}
                className="flex items-center gap-2 rounded-xl bg-next-cyan px-5 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50"
              >
                <Bot className="h-4 w-4" />
                {step === "loading" ? "Analisando..." : "Revisar com IA"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ icon, title, children }) {
  return (
    <div className="rounded-xl border border-border bg-secondary p-4 space-y-2">
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{title}</span>
      </div>
      {children}
    </div>
  );
}
