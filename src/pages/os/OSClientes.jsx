import { ListToolbar, CompactFilterSelect } from "@/components/os/ListToolbar";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { AlertTriangle, Plus, RefreshCw } from "lucide-react";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/shared/PageState";
import { ArchivedClients } from "@/features/os/clientes/ArchivedClients";
import { appParams } from "@/lib/app-params";
import { getOperationalAccessScope } from "@/services/access/operational-cache";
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
    { id: "quiz_site_next", label: "Site" },
    { id: "cadastro_manual", label: "Manual" },
];
export default function OSClientes() {
    const { canPerform, canAccessModule, empresaId, switchingWorkspace } = useAuth();
    const archiveScope = appParams.nativeSession === true && !switchingWorkspace && empresaId &&
        canPerform("restore", "Cliente") ? getOperationalAccessScope() : "";
    const filterOptions = archiveScope ? [...VIEW_PRESETS, { id: "arquivados", label: "Arquivados" }] : VIEW_PRESETS;
    const [params, setParams] = useSearchParams();
    const focusedClient = params.get("cliente") || "";
    const clearFocus = () => { const next = new URLSearchParams(params); next.delete("cliente"); setParams(next); };
    const [search, setSearch] = useState("");
    const [selectedView, setView] = useState("ativo");
    const view = selectedView === "arquivados" && !archiveScope ? "ativo" : selectedView;
    const archiveView = !focusedClient && view === "arquivados" && Boolean(archiveScope);
    const [selectedCliente, setSelectedCliente] = useState(null);
    const [modalOpen, setModalOpen] = useState(false);
    const { clientes, stats, isLoading, isFetching, error, refetchAll, getContractCount } = useClientesPageData();
    const filtered = useMemo(() => {
        return clientes.filter((cliente) => {
            if (focusedClient) return String(cliente.id) === focusedClient;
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
    }, [clientes, view, search, focusedClient]);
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
      <ListToolbar title="CRM" search={search} onSearchChange={setSearch} searchLabel="Buscar clientes por nome, e-mail, telefone ou cidade"
        actions={<>
          {!archiveView ? <button type="button" aria-label="Atualizar clientes" title="Atualizar" onClick={() => void refetchAll()} disabled={isFetching} className="os-toolbar-icon"><RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /></button> : null}
          {!archiveView && canPerform("create", "Cliente") ? <button type="button" aria-label="Novo cliente" onClick={handleCreate} className="os-toolbar-primary"><Plus className="h-4 w-4" /> Novo</button> : null}
        </>}
        controls={<CompactFilterSelect label="Filtrar clientes" value={view} onChange={setView} options={filterOptions} />}
      />

      {focusedClient ? <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-sm"><span>Cliente solicitado</span><button type="button" onClick={clearFocus} className="font-semibold text-next-pink">Ver todos os clientes</button></div> : null}
      {archiveView ? <ArchivedClients key={archiveScope} empresaId={empresaId} accessScope={archiveScope} search={search} /> : <>
      <MetricGrid className="sm:grid-cols-3" items={[
            { label: "Total", value: stats.total },
            { label: "Leads", value: stats.leads },
            { label: "Ativos", value: stats.ativos },
            { label: "Pausados", value: stats.pausados },
            { label: "Encerrados", value: stats.encerrados },
            { label: "Com contratos", value: stats.comContratos },
        ]} />

      {isLoading ? (<LoadingBlock heightClassName="h-40"/>) : error ? (<ErrorBlock message="Não foi possível carregar os clientes." onRetry={() => void refetchAll()}/>) : filtered.length === 0 ? (<EmptyBlock message="Nenhum resultado encontrado."/>) : (<div className="os-crm-table overflow-hidden rounded-2xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table aria-label="Clientes" className="os-crm-list w-full">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Nome</th>
                  <th className="hidden md:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Documento</th>
                  <th className="hidden sm:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Contato</th>
                  <th className="hidden md:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Endereço</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Status</th>
                  <th className="hidden lg:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Origem</th>
                  <th className="hidden xl:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Contratos</th>
                  <th scope="col" className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground">Ações</th>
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
                        <button type="button" aria-label={`Abrir cliente ${clientDisplayName(cliente)}`} onClick={(event) => { event.stopPropagation(); handleEdit(cliente); }} className="flex min-h-11 min-w-0 w-full items-center gap-2 text-left">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-next-pink/15 text-xs font-bold text-next-pink">
                            {cliente.nome?.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-foreground">
                              {clientDisplayName(cliente)}
                              {cliente.duplicidade_sinalizada ? <AlertTriangle {...{ className: "h-3 w-3 text-yellow-400", title: "Possível duplicidade" }}/> : null}
                            </p>
                            <p className="text-xs text-muted-foreground">{cliente.tipo_pessoa === "pj" ? "Pessoa Jurídica" : cliente.nome_fantasia ? "Pessoa Física · empresa vinculada" : "Pessoa Física"}</p>
                          </div>
                        </button>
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

                      <td className="px-4 py-3"><div className="flex flex-wrap items-center justify-end gap-2">{canAccessModule?.("propostas_ia") && canPerform("create", "ConversaIA") ? <Link to={`/os/propostas?cliente=${encodeURIComponent(cliente.id)}`} onClick={event => event.stopPropagation()} className="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-next-cyan" aria-label={`Nova proposta para ${clientDisplayName(cliente)}`}>Proposta</Link> : null}{canPerform("create", "Contrato") ? <Link to={`/os/contratos?novo=1&cliente=${encodeURIComponent(cliente.id)}`} onClick={event => event.stopPropagation()} className="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-next-cyan" aria-label={`Novo contrato para ${clientDisplayName(cliente)}`}>Contrato</Link> : null}</div></td>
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
      </>}
    </div>);
}
