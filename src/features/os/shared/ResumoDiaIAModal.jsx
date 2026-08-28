// @ts-nocheck
import { useState } from "react";
import { invokeNextosAI } from "@/services/ai/nextosAIClient";
import { X, Sparkles, RefreshCw, Clock, Copy, Check } from "lucide-react";
import { AIMessageContent } from "@/components/os/AIMessageContent";
import { normalizeAIContent } from "@/services/ai/aiResponse";
import { formatDateBR } from "@/lib/date-format";

function buildPrompt(sections, clienteMap) {
  const fmt = (arr, fn) => arr.length ? arr.map(fn).join("\n") : "Nenhum";

  const tarefasHoje = fmt(sections.tarefasHoje, (t) =>
    `- ${t.titulo} | cliente: ${clienteMap[t.cliente_id]?.nome || "?"} | responsável: ${t.responsavel || "sem responsável"} | prioridade: ${t.prioridade || "normal"}`
  );
  const tarefasAtrasadas = fmt(sections.tarefasAtrasadas, (t) => {
    const dias = t.prazo ? Math.round((new Date() - new Date(`${t.prazo}T12:00:00`)) / 86400000) : "?";
    return `- ${t.titulo} | ${dias}d de atraso | responsável: ${t.responsavel || "sem responsável"} | prioridade: ${t.prioridade || "normal"}`;
  });
  const pecasRevisao = fmt(sections.pecasRevisao, (p) =>
    `- ${p.nome_peca} | cliente: ${clienteMap[p.cliente_id]?.nome || "?"} | responsável: ${p.responsavel || "?"}`
  );
  const pecasAprovacao = fmt(sections.pecasAprovacao, (p) =>
    `- ${p.nome_peca} | cliente: ${clienteMap[p.cliente_id]?.nome || "?"} | prazo: ${formatDateBR(p.prazo, "?")}`
  );
  const cobrancasHoje = fmt(sections.cobrancasHoje, (f) =>
    `- ${f.registro_financeiro} | cliente: ${clienteMap[f.cliente_id]?.nome || "?"} | valor: R$${f.total_previsto || 0}`
  );
  const cobrancasAtrasadas = fmt(sections.cobrancasAtrasadas, (f) => {
    const dias = f.data_vencimento ? Math.round((new Date() - new Date(`${f.data_vencimento}T12:00:00`)) / 86400000) : "?";
    return `- ${f.registro_financeiro} | cliente: ${clienteMap[f.cliente_id]?.nome || "?"} | valor: R$${f.total_previsto || 0} | ${dias}d de atraso`;
  });
  const ciclosAtencao = fmt(sections.ciclosAtencao, (c) =>
    `- ${c.nome_ciclo} | saúde: ${c.saude_do_ciclo} | ${c.percentual_do_ciclo || 0}% concluído | prazo: ${formatDateBR(c.prazo_do_mes, "?")}`
  );
  const semResponsavel = fmt(sections.tarefasSemResponsavel.slice(0, 10), (t) =>
    `- ${t.titulo} | ${clienteMap[t.cliente_id]?.nome || "?"}`
  );

  return `Você é um gerente de operações sênior de uma empresa de crescimento, marketing e tecnologia.

Hoje é ${new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}.

Analise os dados operacionais abaixo e gere um resumo executivo do dia. Use linguagem direta, de gestor, com foco em ação. Seja objetivo e prático.

=== TAREFAS COM VENCIMENTO HOJE (${sections.tarefasHoje.length}) ===
${tarefasHoje}

=== TAREFAS ATRASADAS (${sections.tarefasAtrasadas.length}) ===
${tarefasAtrasadas}

=== ENTREGÁVEIS EM REVISÃO INTERNA (${sections.pecasRevisao.length}) ===
${pecasRevisao}

=== ENTREGÁVEIS AGUARDANDO APROVAÇÃO DO CLIENTE (${sections.pecasAprovacao.length}) ===
${pecasAprovacao}

=== COBRANÇAS VENCENDO HOJE (${sections.cobrancasHoje.length}) ===
${cobrancasHoje}

=== COBRANÇAS ATRASADAS (${sections.cobrancasAtrasadas.length}) ===
${cobrancasAtrasadas}

=== CICLOS QUE PRECISAM DE ATENÇÃO (${sections.ciclosAtencao.length}) ===
${ciclosAtencao}

=== TAREFAS SEM RESPONSÁVEL (${sections.tarefasSemResponsavel.length}) ===
${semResponsavel}

---

Gere o resumo em Markdown com estas seções obrigatórias:

## 📋 Situação Geral
(2-3 frases descrevendo o panorama do dia)

## ✅ Principais tarefas do dia
(liste as mais importantes com contexto)

## 🚨 Tarefas atrasadas prioritárias
(destaque as mais críticas, máximo 5)

## 🎬 Entregáveis que precisam de ação
(revisão e aprovação agrupadas)

## 💰 Cobranças próximas e atrasadas
(resumo financeiro do dia)

## ⚠️ Clientes que precisam de atenção
(identifique clientes com múltiplos problemas)

## 🎯 Sugestão de prioridade para hoje
(ordem recomendada de ação numerada)

## 🔥 Riscos operacionais
(riscos identificados e impacto potencial)

## ➡️ Próximas ações recomendadas
(lista de ações concretas para a equipe, no formato "Fazer X porque Y")`;
}

export function ResumoDiaIAModal({ open, onClose, sections, clienteMap }) {
  const [step, setStep] = useState("idle"); // idle | loading | result
  const [resumo, setResumo] = useState("");
  const [geradoEm, setGeradoEm] = useState(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleGerar = async () => {
    setStep("loading");
    try {
      const res = await invokeNextosAI("resumo-dia", { prompt: buildPrompt(sections, clienteMap) });
      setResumo(normalizeAIContent(res));
      setGeradoEm(new Date());
      setStep("result");
    } catch (err) {
      window.alert("Erro ao gerar resumo: " + (err?.message || "tente novamente."));
      setStep("idle");
    }
  };

  const handleClose = () => {
    onClose();
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(normalizeAIContent(resumo));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="os-modal-overlay fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-next-pink" />
            <h2 className="text-lg font-black text-foreground">Resumo do dia com IA</h2>
          </div>
          <button onClick={handleClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === "idle" && (
            <div className="flex flex-col items-center gap-4 py-10 text-center">
              <Sparkles className="h-12 w-12 text-next-pink/30" />
              <div>
                <p className="text-base font-semibold text-foreground">Pronto para analisar o dia</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  A IA vai analisar tarefas, entregáveis, cobranças e ciclos atuais<br />e gerar um resumo executivo com sugestões de ação.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                {[
                  { label: "Tarefas hoje", v: sections.tarefasHoje.length },
                  { label: "Atrasadas", v: sections.tarefasAtrasadas.length, alert: sections.tarefasAtrasadas.length > 0 },
                  { label: "Cobranças vencendo", v: sections.cobrancasHoje.length },
                  { label: "Cobranças atrasadas", v: sections.cobrancasAtrasadas.length, alert: sections.cobrancasAtrasadas.length > 0 },
                ].map((s) => (
                  <div key={s.label} className={`rounded-xl border p-3 ${s.alert ? "border-red-500/20 bg-red-500/5" : "border-border bg-secondary"}`}>
                    <p className="text-muted-foreground">{s.label}</p>
                    <p className={`text-xl font-black ${s.alert ? "text-red-400" : "text-foreground"}`}>{s.v}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === "loading" && (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <RefreshCw className="h-10 w-10 animate-spin text-next-pink" />
              <p className="text-sm text-muted-foreground">Analisando todos os dados do sistema...</p>
              <p className="text-xs text-muted-foreground">Isso pode levar alguns segundos.</p>
            </div>
          )}

          {step === "result" && (
            <div className="space-y-4">
              {geradoEm && (
                <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
                  <Clock className="h-3.5 w-3.5" />
                  Gerado em {geradoEm.toLocaleDateString("pt-BR")} às {geradoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                </div>
              )}
              <div className="rounded-xl border border-border bg-secondary/40 p-4">
                <AIMessageContent content={resumo} />
              </div>
              <button type="button" onClick={() => void handleCopy()}
                className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground">
                {copied ? <Check className="h-2.5 w-2.5 text-green-500" /> : <Copy className="h-2.5 w-2.5" />}
                {copied ? "Copiado!" : "Copiar"}
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
          <button onClick={handleClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60">
            Fechar
          </button>
          <div className="flex gap-2">
            {step === "result" && (
              <button
                type="button"
                onClick={() => void handleGerar()}
                className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground hover:opacity-80"
              >
                <RefreshCw className="h-4 w-4" /> Regerar
              </button>
            )}
            {step !== "result" && (
              <button
                type="button"
                onClick={() => void handleGerar()}
                disabled={step === "loading"}
                className="flex items-center gap-2 rounded-xl bg-next-pink px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {step === "loading" ? "Analisando..." : "Gerar resumo do dia"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
