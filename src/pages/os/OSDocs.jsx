// @ts-nocheck
import { Link2, Workflow } from "lucide-react";

const SECTIONS = [
  {
    title: "Fluxo principal do sistema",
    points: [
      "1. Cliente entra como lead ou cadastro manual.",
      "2. Contrato vincula cliente + produto do catálogo + valor.",
      "3. Ao abrir o ciclo do mês, o sistema cria tarefas padrão.",
      "4. O financeiro nasce vinculado ao contrato/ciclo.",
      "5. Peças de conteúdo acompanham a fila editorial até publicação.",
    ],
  },
  {
    title: "Checklist de operação mensal",
    points: [
      "Onboarding e coleta de pautas.",
      "Planejamento do mês e calendário.",
      "Roteiros, gravação, edição e revisão.",
      "Envio para aprovação e agendamento.",
      "Fechamento financeiro e renovação.",
    ],
  },
  {
    title: "Padrão de nomenclatura",
    points: [
      "Contrato: CONTRATO 000X - CLIENTE.",
      "Ciclo: Ciclo AAAA-MM - CLIENTE.",
      "Peças: [canal] [tema] [ordem].",
      "Financeiro: AAAA-MM - CLIENTE.",
    ],
  },
];

export default function OSDocs() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-3xl font-black text-white">Documentação interna</h1>
        <p className="text-white/40 text-sm mt-1">Guia rápido do NEXT OS para operação e padronização</p>
      </div>

      <div className="bg-card border border-border rounded-2xl p-6 mb-6">
        <div className="flex items-center gap-3 mb-4">
          <Workflow className="w-5 h-5 text-next-cyan" />
          <h2 className="text-lg font-bold text-white">Mapa do fluxo</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-sm">
          {["Clientes", "Contratos", "Ciclos", "Tarefas / Peças", "Financeiro"].map((item, index) => (
            <div key={item} className="bg-secondary border border-border rounded-xl p-4 text-center text-white/70">
              <p className="font-semibold text-white">{item}</p>
              {index < 4 && <p className="text-next-pink mt-2">→</p>}
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {SECTIONS.map((section) => (
          <div key={section.title} className="bg-card border border-border rounded-2xl p-6">
            <h3 className="text-white font-bold mb-3">{section.title}</h3>
            <div className="space-y-2">
              {section.points.map((point) => <p key={point} className="text-white/40 text-sm">{point}</p>)}
            </div>
          </div>
        ))}
      </div>

      <div className="bg-card border border-border rounded-2xl p-6 mt-6">
        <div className="flex items-center gap-2 mb-3 text-next-cyan"><Link2 className="w-4 h-4" /><span className="font-semibold">Atalhos úteis</span></div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
          <div className="bg-secondary border border-border rounded-xl p-4 text-white/60">Use <span className="text-white">Contratos</span> para abrir o fluxo do mês.</div>
          <div className="bg-secondary border border-border rounded-xl p-4 text-white/60">Use <span className="text-white">Ciclos</span> para recalcular progresso e saúde.</div>
          <div className="bg-secondary border border-border rounded-xl p-4 text-white/60">Use <span className="text-white">Peças</span> para acompanhar produção e publicação.</div>
        </div>
      </div>
    </div>
  );
}
