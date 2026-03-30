import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Users, FileText, RefreshCw, CheckSquare, DollarSign, TrendingUp, AlertCircle, Clock } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Link } from "react-router-dom";

function StatCard({ icon: Icon, label, value, sub, color = "pink", to }) {
  const colors = {
    pink: "from-next-pink/20 to-transparent border-next-pink/20",
    cyan: "from-next-cyan/20 to-transparent border-next-cyan/20",
    purple: "from-next-purple/20 to-transparent border-next-purple/20",
    green: "from-green-500/20 to-transparent border-green-500/20",
    yellow: "from-yellow-500/20 to-transparent border-yellow-500/20",
  };
  const iconColors = { pink: "text-next-pink", cyan: "text-next-cyan", purple: "text-next-purple", green: "text-green-400", yellow: "text-yellow-400" };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={`relative bg-gradient-to-br ${colors[color]} border rounded-2xl p-5 overflow-hidden`}
    >
      <div className="flex items-start justify-between mb-4">
        <div className={`w-10 h-10 rounded-xl bg-black/30 flex items-center justify-center ${iconColors[color]}`}>
          <Icon className="w-5 h-5" />
        </div>
        {to && <Link to={to} className="text-white/30 hover:text-white text-xs transition-colors">Ver →</Link>}
      </div>
      <div className="text-3xl font-black text-white mb-1">{value}</div>
      <div className="text-white/60 text-sm">{label}</div>
      {sub && <div className="text-white/30 text-xs mt-1">{sub}</div>}
    </motion.div>
  );
}

export default function OSDashboard() {
  const [data, setData] = useState({ clientes: [], contratos: [], ciclos: [], tarefas: [], financeiro: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      base44.entities.Cliente.list(),
      base44.entities.Contrato.list(),
      base44.entities.CicloMensal.list(),
      base44.entities.Tarefa.list(),
      base44.entities.Financeiro.list(),
    ]).then(([clientes, contratos, ciclos, tarefas, financeiro]) => {
      setData({ clientes, contratos, ciclos, tarefas, financeiro });
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const leads = data.clientes.filter(c => c.status === "lead").length;
  const ativos = data.clientes.filter(c => c.status === "ativo").length;
  const contratosAtivos = data.contratos.filter(c => c.status_contrato === "ativo").length;
  const ciclosMes = data.ciclos.length;
  const ciclosRisco = data.ciclos.filter(c => c.saude_do_ciclo === "critico" || c.saude_do_ciclo === "atencao").length;
  const tarefasTotais = data.tarefas.length;
  const tarefasConcluidas = data.tarefas.filter(t => t.concluida).length;
  const tarefasAtrasadas = data.tarefas.filter(t => !t.concluida && t.prazo && new Date(t.prazo) < new Date()).length;
  const pagamentosPendentes = data.financeiro.filter(f => f.status_pagamento === "pendente").length;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-4 border-white/10 border-t-next-pink rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-black text-white">Dashboard</h1>
        <p className="text-white/40 text-sm mt-1">Visão geral da operação da NEXT</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 mb-8">
        <StatCard icon={Users} label="Leads ativos" value={leads} color="pink" to="/os/clientes" />
        <StatCard icon={TrendingUp} label="Clientes ativos" value={ativos} color="cyan" to="/os/clientes" />
        <StatCard icon={FileText} label="Contratos ativos" value={contratosAtivos} color="purple" to="/os/contratos" />
        <StatCard icon={RefreshCw} label="Ciclos do mês" value={ciclosMes} color="green" to="/os/ciclos" />
        <StatCard icon={AlertCircle} label="Ciclos em risco" value={ciclosRisco} color="yellow" to="/os/ciclos" />
        <StatCard icon={CheckSquare} label="Tarefas concluídas" value={`${tarefasConcluidas}/${tarefasTotais}`} color="cyan" to="/os/tarefas" />
        <StatCard icon={Clock} label="Tarefas atrasadas" value={tarefasAtrasadas} color="pink" to="/os/tarefas" />
        <StatCard icon={DollarSign} label="Pagamentos pendentes" value={pagamentosPendentes} color="yellow" to="/os/financeiro" />
      </div>

      {/* Recent leads */}
      <div className="bg-card border border-border rounded-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-white">Leads recentes</h2>
          <Link to="/os/clientes" className="text-next-pink text-sm hover:text-white transition-colors">Ver todos →</Link>
        </div>
        {data.clientes.filter(c => c.status === "lead").slice(0, 5).length === 0 ? (
          <p className="text-white/30 text-sm">Nenhum lead ainda.</p>
        ) : (
          <div className="space-y-3">
            {data.clientes.filter(c => c.status === "lead").slice(0, 5).map(cliente => (
              <div key={cliente.id} className="flex items-center justify-between py-2 border-b border-white/5 last:border-0">
                <div>
                  <p className="text-white text-sm font-medium">{cliente.nome}</p>
                  <p className="text-white/30 text-xs">{cliente.email || cliente.telefone_whatsapp}</p>
                </div>
                <span className="bg-next-pink/10 text-next-pink text-xs font-medium px-2 py-0.5 rounded-full border border-next-pink/20">
                  {cliente.origem === "quiz_site_next" ? "Quiz" : "Manual"}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}