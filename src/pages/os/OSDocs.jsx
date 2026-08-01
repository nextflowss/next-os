import { Link } from "react-router-dom";
import { Link2, Workflow } from "lucide-react";

const SECTIONS = [
  {
    title: "Fluxo principal do sistema",
    points: [
      "1. Cliente entra como lead ou cadastro manual.",
      "2. Contrato vincula cliente + produto do catálogo + valor.",
      "3. Ao abrir o ciclo do mês, o sistema cria tarefas e peça padrão.",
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
      "Contrato: CONTRATO 000X.",
      "Ciclo: Ciclo AAAA-MM - CLIENTE.",
      "Peças: Criar X vídeos.",
      "Financeiro: AAAA-MM - CLIENTE.",
    ],
  },
];

export const PRODUCTION_SHORTCUTS = [
  { label: "Tarefas", to: "/os/tarefas", description: "Ver tarefas e acompanhar a execução operacional." },
  { label: "Ciclos Mensais", to: "/os/ciclos", description: "Ver ciclos, progresso e saúde mensal." },
  { label: "Peças de Conteúdo", to: "/os/pecas", description: "Ver a fila editorial e a publicação das entregas." },
  { label: "Roteiros IA", to: "/os/roteiros", description: "Criar e acompanhar roteiros vinculados à produção." },
];

const SHORTCUTS = [
  { label: "Clientes", to: "/os/clientes", description: "Cadastro e status automáticos do CRM." },
  { label: "Contratos", to: "/os/contratos", description: "Contratos, código sequencial e filtros avançados." },
  ...PRODUCTION_SHORTCUTS,
  { label: "Financeiro", to: "/os/financeiro", description: "Vencimentos, saúde financeira e renovações." },
];

export default function OSDocs() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-black text-foreground">Documentação interna</h1>
        <p className="mt-1 text-sm text-muted-foreground">Guia rápido do Next OS para operação e padronização</p>
      </div>

      <div className="mb-6 rounded-2xl border border-border bg-card p-6">
        <div className="mb-4 flex items-center gap-3">
          <Workflow className="h-5 w-5 text-next-cyan" />
          <h2 className="text-lg font-bold text-foreground">Mapa do fluxo</h2>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 xl:grid-cols-6">
          {["Clientes", "Contratos", "Ciclos Mensais", "Tarefas", "Peças de Conteúdo", "Financeiro"].map((item, index) => (
            <div key={item} className="rounded-xl border border-border bg-secondary p-4 text-center text-foreground/60">
              <p className="font-semibold text-foreground">{item}</p>
              {index < 5 ? <p className="mt-2 text-next-pink">→</p> : null}
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {SECTIONS.map((section) => (
          <div key={section.title} className="rounded-2xl border border-border bg-card p-6">
            <h3 className="mb-3 font-bold text-foreground">{section.title}</h3>
            <div className="space-y-2">
              {section.points.map((point) => <p key={point} className="text-sm text-muted-foreground">{point}</p>)}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 rounded-2xl border border-border bg-card p-6">
        <div className="mb-4 flex items-center gap-2 text-next-cyan">
          <Link2 className="h-4 w-4" />
          <span className="font-semibold">Atalhos úteis</span>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {SHORTCUTS.map((shortcut) => (
            <Link key={shortcut.to} to={shortcut.to}
              className="rounded-xl border border-border bg-secondary p-4 text-sm text-foreground/60 transition-colors hover:border-next-pink/30 hover:text-foreground">
              <p className="font-semibold text-foreground">{shortcut.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">{shortcut.description}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
