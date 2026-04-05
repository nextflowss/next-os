import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Plus, RefreshCw, Search } from "lucide-react";

import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { ClienteModal } from "@/features/os/clientes/ClienteModal";
import { useClientesPageData } from "@/hooks/next-os/useNextOS";
import type { Cliente, ClienteStatus } from "@/types/next-os";

const STATUS_COLORS: Record<ClienteStatus, string> = {
  lead: "bg-next-pink/10 text-next-pink border-next-pink/20",
  ativo: "bg-green-500/10 text-green-400 border-green-500/20",
  pausado: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  encerrado: "bg-white/5 text-white/30 border-white/10",
};

export default function OSClientes() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"todos" | ClienteStatus>("todos");
  const [selectedCliente, setSelectedCliente] = useState<Cliente | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const { clientes, stats, isLoading, isFetching, error, refetchAll, getContractCount } = useClientesPageData();

  const filtered = useMemo(() => {
    return clientes.filter((cliente) => {
      const searchValue = search.toLowerCase();
      const matchSearch =
        !search ||
        cliente.nome?.toLowerCase().includes(searchValue) ||
        cliente.email?.toLowerCase().includes(searchValue) ||
        cliente.telefone_whatsapp?.includes(search);
      const matchFilter = filter === "todos" || cliente.status === filter;
      return matchSearch && matchFilter;
    });
  }, [clientes, filter, search]);

  const handleCreate = () => {
    setSelectedCliente(null);
    setModalOpen(true);
  };

  const handleEdit = (cliente: Cliente) => {
    setSelectedCliente(cliente);
    setModalOpen(true);
  };

  const handleModalChange = (open: boolean) => {
    setModalOpen(open);
    if (!open) setSelectedCliente(null);
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-white">Leads / Clientes</h1>
          <p className="text-sm text-white/40">CRM operacional do NEXT OS</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void refetchAll()}
            className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-white/70 transition-colors hover:text-white"
            disabled={isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </button>

          <button
            type="button"
            onClick={handleCreate}
            className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-next-pink/90"
          >
            <Plus className="h-4 w-4" /> Novo
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-4">
        {[
          { label: "Total", value: stats.total },
          { label: "Leads", value: stats.leads },
          { label: "Ativos", value: stats.ativos },
          { label: "Pausados", value: stats.pausados },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="mb-1 text-xs text-white/40">{card.label}</p>
            <p className="text-2xl font-black text-white">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <input
            type="text"
            placeholder="Buscar por nome, e-mail ou telefone..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-full rounded-xl border border-border bg-card py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-white/30 focus:border-next-pink/50 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {["todos", "lead", "ativo", "pausado", "encerrado"].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status as typeof filter)}
              className={`rounded-xl border px-3 py-2 text-xs font-medium capitalize transition-all ${
                filter === status
                  ? "border-next-pink/30 bg-next-pink/10 text-next-pink"
                  : "border-border text-white/40 hover:text-white"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <LoadingBlock heightClassName="h-40" />
      ) : error ? (
        <ErrorBlock message="Não foi possível carregar os clientes." onRetry={() => void refetchAll()} />
      ) : filtered.length === 0 ? (
        <EmptyBlock message="Nenhum resultado encontrado." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/5">
                  {["Nome", "Contato", "Status", "Origem", "Faturamento", "Contratos", ""].map((header) => (
                    <th key={header} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-white/30">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((cliente, index) => (
                  <motion.tr
                    key={cliente.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: index * 0.03 }}
                    className="border-b border-white/5 transition-colors last:border-0 hover:bg-white/[0.02]"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-next-pink/15 text-xs font-bold text-next-pink">
                          {cliente.nome?.charAt(0)}
                        </div>
                        <div>
                          <p className="flex items-center gap-1 text-sm font-medium text-white">
                            {cliente.nome}
                            {cliente.duplicidade_sinalizada ? (
                              <AlertTriangle className="h-3 w-3 text-yellow-400" title="Possível duplicidade" />
                            ) : null}
                          </p>
                          {cliente.cidade ? <p className="text-xs text-white/30">{cliente.cidade}</p> : null}
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <p className="text-xs text-white/60">{cliente.email}</p>
                      <p className="text-xs text-white/40">{cliente.telefone_whatsapp}</p>
                    </td>

                    <td className="px-4 py-3">
                      <span className={`rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${STATUS_COLORS[cliente.status || "lead"] || ""}`}>
                        {cliente.status}
                      </span>
                    </td>

                    <td className="px-4 py-3">
                      <span className="text-xs text-white/30">{cliente.origem === "quiz_site_next" ? "Quiz" : "Manual"}</span>
                    </td>

                    <td className="px-4 py-3">
                      <span className="text-xs text-white/50">{cliente.faturamento_mensal || "-"}</span>
                    </td>

                    <td className="px-4 py-3">
                      <span className="text-xs text-white/40">{getContractCount(cliente.id)}</span>
                    </td>

                    <td className="px-4 py-3">
                      <button type="button" onClick={() => handleEdit(cliente)} className="text-xs text-white/30 transition-colors hover:text-white">
                        Editar
                      </button>
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ClienteModal open={modalOpen} onOpenChange={handleModalChange} cliente={selectedCliente} />
    </div>
  );
}
