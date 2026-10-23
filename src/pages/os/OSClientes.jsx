import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Plus, RefreshCw, Search } from "lucide-react";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { ClienteModal } from "@/features/os/clientes/ClienteModal";
import { useClientesPageData } from "@/hooks/next-os/useNextOS";
import { CLIENT_ORIGIN_OPTIONS } from "@/lib/next-os-constants";
import { MetricGrid } from "@/components/os/MetricGrid";
import { useAuth } from "@/lib/AuthContext";
import { clientDisplayName } from "@/lib/client-display";
const STATUS_COLORS = {
    lead: "bg-next-pink/10 text-next-pink border-next-pink/20",
    ativo: "bg-green-500/10 text-green-400 border-green-500/20",
    pausado: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
    encerrado: "bg-muted text-muted-foreground border-border",
};
const VIEW_PRESETS = [
    { id: "todos", label: "Todos" },
    { id: "lead", label: "Leads" },
    { id: "ativo", label: "Ativos" },
    { id: "pausado", label: "Pausados" },
    { id: "encerrado", label: "Encerrados" },
    { id: "quiz_site_next", label: "Quiz / site" },
    { id: "cadastro_manual", label: "Cadastro manual" },
];
export default function OSClientes() {
    const { canPerform } = useAuth();
    const [search, setSearch] = useState("");
    const [view, setView] = useState("todos");
    const [selectedCliente, setSelectedCliente] = useState(null);
    const [modalOpen, setModalOpen] = useState(false);
    const { clientes, stats, isLoading, isFetching, error, refetchAll, getContractCount } = useClientesPageData();
    const filtered = useMemo(() => {
        return clientes.filter((cliente) => {
            const searchValue = search.toLowerCase();
            const searchableAddress = [cliente.cidade, cliente.estado].filter(Boolean).join(" ").toLowerCase();
            const matchSearch = !search ||
                cliente.nome?.toLowerCase().includes(searchValue) ||
                cliente.nome_fantasia?.toLowerCase().includes(searchValue) ||
                cliente.razao_social?.toLowerCase().includes(searchValue) ||
                cliente.email?.toLowerCase().includes(searchValue) ||
                cliente.telefone_whatsapp?.includes(search) ||
                searchableAddress.includes(searchValue);
            let matchView = true;
            if (["lead", "ativo", "pausado", "encerrado"].includes(view)) {
                matchView = cliente.status === view;
            }
            if (["quiz_site_next", "cadastro_manual"].includes(view)) {
                matchView = cliente.origem === view;
            }
            return matchSearch && matchView;
        });
    }, [clientes, view, search]);
    const handleCreate = () => {
        setSelectedCliente(null);
        setModalOpen(true);
    };
    const handleEdit = (cliente) => {
        setSelectedCliente(cliente);
        setModalOpen(true);
    };
    const handleModalChange = (open) => {
        setModalOpen(open);
        if (!open)
            setSelectedCliente(null);
    };
    return (<div className="os-page">
      <div className="os-page-header mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">CRM</h1>
          <p className="text-sm text-muted-foreground">Leads e clientes · primeira etapa do fluxo comercial</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void refetchAll()} className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground transition-colors hover:opacity-80" disabled={isFetching}>
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`}/>
            Atualizar
          </button>

          {canPerform("create", "Cliente") ? <button type="button" onClick={handleCreate} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-next-pink/90">
            <Plus className="h-4 w-4"/> Novo
          </button> : null}
        </div>
      </div>

      <MetricGrid className="sm:grid-cols-3" items={[
            { label: "Total", value: stats.total },
            { label: "Leads", value: stats.leads },
            { label: "Ativos", value: stats.ativos },
            { label: "Pausados", value: stats.pausados },
            { label: "Encerrados", value: stats.encerrados },
            { label: "Com contratos", value: stats.comContratos },
        ]} />

      <div className="os-filter-bar">
        <div className="os-filter-search relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/30"/>
          <input type="text" placeholder="Buscar..." aria-label="Buscar clientes por nome, e-mail, telefone ou cidade" value={search} onChange={(event) => setSearch(event.target.value)} className="w-full rounded-xl border border-border bg-card py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-next-pink/50 focus:outline-none"/>
        </div>

        <select value={view} onChange={(event) => setView(event.target.value)} className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground">
          {VIEW_PRESETS.map((preset) => (<option key={preset.id} value={preset.id}>
              {preset.label}
            </option>))}
        </select>
      </div>

      <div className="os-segment-strip mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {VIEW_PRESETS.map((preset) => (<button key={preset.id} type="button" onClick={() => setView(preset.id)} className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-all ${view === preset.id ? "border-next-pink/30 bg-next-pink/10 text-next-pink" : "border-border text-foreground hover:border-foreground/30"}`}>
            {preset.label}
          </button>))}
      </div>

      {isLoading ? (<LoadingBlock heightClassName="h-40"/>) : error ? (<ErrorBlock message="Não foi possível carregar os clientes." onRetry={() => void refetchAll()}/>) : filtered.length === 0 ? (<EmptyBlock message="Nenhum resultado encontrado."/>) : (<div className="os-crm-table overflow-hidden rounded-2xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px]">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Nome</th>
                  <th className="hidden md:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Documento</th>
                  <th className="hidden sm:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Contato</th>
                  <th className="hidden md:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Endereço</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Status</th>
                  <th className="hidden lg:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Origem</th>
                  <th className="hidden xl:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Contratos</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((cliente, index) => {
                const documento = cliente.tipo_pessoa === "pj" ? cliente.cnpj : cliente.cpf;
                const endereco = [cliente.cidade, cliente.estado].filter(Boolean).join("/");
                const origemLabel = CLIENT_ORIGIN_OPTIONS.find((item) => item.value === cliente.origem)?.label || cliente.origem || "—";
                return (
                    <motion.tr
                      key={cliente.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: index * 0.02 }}
                      className="os-crm-row border-b border-border transition-colors last:border-0 hover:bg-foreground/[0.02]"
                      onClick={() => handleEdit(cliente)}
                      style={{ cursor: "pointer" }}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-next-pink/15 text-xs font-bold text-next-pink">
                            {cliente.nome?.charAt(0)}
                          </div>
                          <div>
                            <p className="flex items-center gap-1 text-sm font-medium text-foreground">
                              {clientDisplayName(cliente)}
                              {cliente.duplicidade_sinalizada ? <AlertTriangle {...{ className: "h-3 w-3 text-yellow-400", title: "Possível duplicidade" }}/> : null}
                            </p>
                            <p className="text-xs text-muted-foreground">{cliente.tipo_pessoa === "pj" ? "Pessoa Jurídica" : cliente.nome_fantasia ? "Pessoa Física · empresa vinculada" : "Pessoa Física"}</p>
                          </div>
                        </div>
                      </td>

                      <td className="hidden md:table-cell px-4 py-3 text-xs text-foreground/50">{documento || "—"}</td>

                      <td className="hidden sm:table-cell px-4 py-3">
                        <p className="text-xs text-foreground/60">{cliente.email || "—"}</p>
                        <p className="text-xs text-muted-foreground">{cliente.telefone_whatsapp || "—"}</p>
                      </td>

                      <td className="hidden md:table-cell px-4 py-3 text-xs text-muted-foreground">{endereco || "—"}</td>

                      <td className="px-4 py-3">
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${STATUS_COLORS[cliente.status || "lead"] || ""}`}>
                          {cliente.status}
                        </span>
                      </td>

                      <td className="hidden lg:table-cell px-4 py-3 text-xs text-muted-foreground">{origemLabel}</td>

                      <td className="hidden xl:table-cell px-4 py-3 text-xs text-foreground/50">{getContractCount(cliente.id)}</td>

                      {/* Coluna de ações removida. Agora, clique em qualquer linha para editar. */}
                      <td className="px-4 py-3"></td>
                    </motion.tr>);
            })}
              </tbody>
            </table>
          </div>
        </div>)}

      <ClienteModal
        open={modalOpen}
        onOpenChange={handleModalChange}
        cliente={selectedCliente}
        onClienteUpdated={(driveData) => setSelectedCliente((current) => current ? { ...current, ...driveData } : current)}
      />
    </div>);
}
