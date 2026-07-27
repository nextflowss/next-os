import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FileText, Lock } from "lucide-react";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { SearchableSelect } from "@/components/shared/SearchableSelect";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@/components/ui/alert-dialog";
import { contratoFormSchema, getContratoDefaultValues, } from "@/features/os/contratos/contrato.schema";
import { useDeleteContratoMutation, useEnsureDriveStructureMutation, useSaveContratoMutation } from "@/hooks/next-os/useNextOS";
import { addDays, createFinancialScheduleForContract, getNextContractCode, normalizeContractCode } from "@/lib/nextos";

const NOME_CONTRATO_OPTIONS = [
  "Serviços de Marketing",
  "Serviços de Comunicação e Marketing",
  "Desenvolvimento e Serviços Digitais",
  "Prestação de Serviços Digitais",
];
export function ContratoModal({ open, onOpenChange, contrato, clientes, catalogo }) {
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [generatedCode, setGeneratedCode] = useState(contrato?.codigo_contrato ?? "");
    const [driveOverrides, setDriveOverrides] = useState({});
    const saveContrato = useSaveContratoMutation();
    const deleteContrato = useDeleteContratoMutation();
    const ensureDriveStructure = useEnsureDriveStructureMutation();
    const { register, handleSubmit, formState: { errors }, reset, watch, setValue, getValues, } = useForm({
        resolver: zodResolver(contratoFormSchema),
        defaultValues: getContratoDefaultValues(contrato),
    });
    // Depênda apenas do id para evitar reset indevido por re-render com o mesmo objeto
    useEffect(() => {
        reset(getContratoDefaultValues(contrato));
    }, [contrato?.id, reset]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        let mounted = true;
        async function loadCode() {
            if (contrato?.id) {
                const normalized = normalizeContractCode(contrato.codigo_contrato ?? "");
                setGeneratedCode(normalized);
                setValue("codigo_contrato", normalized, { shouldDirty: false });
                return;
            }
            const nextCode = await getNextContractCode();
            if (!mounted)
                return;
            setGeneratedCode(nextCode);
            setValue("codigo_contrato", nextCode, { shouldDirty: false });
        }
        if (open) {
            void loadCode();
        }
        return () => {
            mounted = false;
        };
    }, [contrato, open, setValue]);
    const isEditing = Boolean(contrato?.id);
    const dataInicio = watch("data_inicio");
    const duracaoMeses = watch("duracao_minima_meses");

    // Auto-calcula data_fim apenas no modo CREATE
    useEffect(() => {
        if (isEditing || !dataInicio || !duracaoMeses) return;
        const endDate = addDays(dataInicio, Number(duracaoMeses) * 30);
        setValue("data_fim", endDate, { shouldDirty: false });
    }, [dataInicio, duracaoMeses, isEditing, setValue]);

    const selectedProductId = watch("produto_catalogo_id");
    const selectedClientId = watch("cliente_id");
    const selectedProduct = useMemo(() => catalogo.find((item) => item.id === selectedProductId) ?? null, [catalogo, selectedProductId]);
    const selectedClient = useMemo(() => clientes.find((item) => item.id === selectedClientId) ?? null, [clientes, selectedClientId]);
    const selectedDriveClient = selectedClient ? { ...selectedClient, ...(driveOverrides[selectedClient.id] || {}) } : null;
    const selectedDriveUrl = selectedDriveClient?.driveFolderUrl
      || (selectedDriveClient?.driveFolderId ? `https://drive.google.com/drive/folders/${selectedDriveClient.driveFolderId}` : "");
    useEffect(() => {
        setValue("link_pasta_cliente", selectedDriveUrl, { shouldDirty: false });
    }, [selectedDriveUrl, setValue]);
    const applyProductDefaults = (productId) => {
        setValue("produto_catalogo_id", productId, { shouldDirty: true, shouldValidate: true });
        const product = catalogo.find((item) => item.id === productId);
        const currentValues = getValues();
        setValue("valor_mensal", Number(currentValues.valor_mensal || 0) || Number(product?.preco || 0), { shouldDirty: true });
        setValue("duracao_minima_meses", Number(currentValues.duracao_minima_meses || 0) || Number(product?.minimo_meses || 0) || 3, { shouldDirty: true });
        setValue("sla_aprovacao", currentValues.sla_aprovacao || product?.aprovacao || "SLA 24h", {
            shouldDirty: true,
        });
        if (!currentValues.nome_contrato && product) {
            setValue("nome_contrato", [selectedClient?.nome, product.nome_produto].filter(Boolean).join(" - "), {
                shouldDirty: true,
            });
        }
    };
    const onSubmit = handleSubmit(async (values) => {
        const { id: _id, ...rawPayload } = values;
        const payload = { ...rawPayload, link_pasta_cliente: selectedDriveUrl };
        const saved = await saveContrato.mutateAsync({ id: contrato?.id, data: payload });
        if (!isEditing && saved?.id) {
            const client = clientes.find((c) => c.id === values.cliente_id);
            const product = catalogo.find((p) => p.id === values.produto_catalogo_id);
            await createFinancialScheduleForContract({
                contract: { ...payload, id: saved.id },
                client,
                product,
            });
            reset(getContratoDefaultValues(undefined));
        }
        onOpenChange(false);
    });
    const handleEnsureDrive = async () => {
        if (!selectedClient?.id) return;
        const result = await ensureDriveStructure.mutateAsync({ clienteId: selectedClient.id });
        setDriveOverrides((current) => ({ ...current, [selectedClient.id]: result?.cliente || {} }));
    };
    const handleDelete = async () => {
        if (!contrato?.id)
            return;
        await deleteContrato.mutateAsync({ id: contrato.id, clientId: contrato.cliente_id });
        setDeleteDialogOpen(false);
        onOpenChange(false);
    };
    const isBusy = saveContrato.isPending || deleteContrato.isPending;
  // Função para imprimir o contrato em PDF (abre nova janela com os detalhes e texto personalizado)
  const handlePrintContrato = () => {
    // obtém valores atuais do formulário
    const vals = getValues();
    const clientName = selectedClient?.nome || "";
    const productName = selectedProduct?.nome_produto || "";
    // cria uma nova janela e escreve o conteúdo
    const win = window.open("", "_blank", "width=800,height=600");
    if (!win) return;
    // Monta o corpo do contrato com detalhes básicos e texto personalizado
    const contratoHtml = `
      <html>
      <head>
        <meta charset="utf-8"/>
        <title>Contrato ${vals.codigo_contrato || ""}</title>
        <style>
          body { font-family: sans-serif; line-height: 1.5; padding: 20px; }
          h1 { font-size: 20px; margin-bottom: 10px; }
          h2 { font-size: 16px; margin-top: 20px; margin-bottom: 5px; }
          p { margin: 0 0 8px; }
          .section { margin-bottom: 16px; }
        </style>
      </head>
      <body>
        <h1>Contrato ${vals.codigo_contrato || ""}</h1>
        <div class="section">
          <h2>Informações do Contrato</h2>
          <p><strong>Nome do contrato:</strong> ${vals.nome_contrato || ""}</p>
          <p><strong>Cliente:</strong> ${clientName}</p>
          <p><strong>Produto:</strong> ${productName}</p>
          <p><strong>Valor mensal:</strong> R$ ${vals.valor_mensal ? Number(vals.valor_mensal).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ""}</p>
          <p><strong>Duração mínima:</strong> ${vals.duracao_minima_meses || ""} meses</p>
          <p><strong>Início:</strong> ${vals.data_inicio || ""}</p>
          ${vals.data_fim ? `<p><strong>Término:</strong> ${vals.data_fim}</p>` : ""}
        </div>
        <div class="section">
          <h2>Texto do Contrato</h2>
          <p>${(vals.contrato_texto_personalizado || "").replace(/\n/g, "<br/>")}</p>
        </div>
      </body>
      </html>
    `;
    win.document.write(contratoHtml);
    win.document.close();
    win.focus();
    win.print();
  };
    const clienteBloqueado = Boolean(contrato?.id);
    const clienteOptions = clientes
        .slice()
        .sort((a, b) => a.nome.localeCompare(b.nome))
        .map((clienteItem) => ({
        value: clienteItem.id,
        label: clienteItem.nome,
        description: [clienteItem.cidade, clienteItem.estado].filter(Boolean).join(" • ") || clienteItem.email || "Sem complemento",
        keywords: [clienteItem.nome_fantasia || "", clienteItem.razao_social || "", clienteItem.telefone_whatsapp || ""],
    }));
    const produtoOptions = catalogo
        .slice()
        .sort((a, b) => a.nome_produto.localeCompare(b.nome_produto))
        .map((produto) => ({
        value: produto.id,
        label: produto.nome_produto,
        description: [produto.linha, produto.faixa_preco_publica || produto.preco_publico_resumo].filter(Boolean).join(" • "),
    }));
    return (<>
      <BaseModal open={open} onOpenChange={onOpenChange} title={contrato?.id ? "Editar contrato" : "Novo contrato"} description="Fluxo comercial → operacional do Next OS" className="max-w-3xl">
        <form onSubmit={onSubmit} className="space-y-6" noValidate>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField label="Código do contrato" required error={errors.codigo_contrato?.message}>
              <div className="relative">
                <input id="codigo_contrato" value={generatedCode || watch("codigo_contrato") || ""} disabled className={`${formControlClassName} pr-10`}/>
                <Lock className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/30"/>
              </div>
            </FormField>

            <FormField label="Nome do contrato" required error={errors.nome_contrato?.message}>
              <select id="nome_contrato" {...register("nome_contrato")} className={formControlClassName}>
                <option value="">Selecione o nome do contrato</option>
                {NOME_CONTRATO_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </FormField>

            <FormField label="Cliente" required error={errors.cliente_id?.message} className="md:col-span-2">
              <SearchableSelect value={selectedClientId} onChange={(value) => setValue("cliente_id", value, { shouldDirty: true, shouldValidate: true })} options={clienteOptions} placeholder="Buscar cliente..." searchPlaceholder="Digite o nome do cliente..." emptyText="Nenhum cliente encontrado." disabled={clienteBloqueado}/>
              {clienteBloqueado ? <p className="mt-1 text-xs text-muted-foreground">Cliente bloqueado após a criação do contrato.</p> : null}
            </FormField>

            <FormField label="Plano / produto" required error={errors.produto_catalogo_id?.message} className="md:col-span-2">
              <SearchableSelect value={selectedProductId} onChange={applyProductDefaults} options={produtoOptions} placeholder="Buscar produto..." searchPlaceholder="Digite o nome do produto..." emptyText="Nenhum produto encontrado."/>
            </FormField>

            <FormField label="Status" error={errors.status_contrato?.message}>
              <select id="status_contrato" {...register("status_contrato")} className={formControlClassName}>
                {["proposta", "ativo", "pausado", "encerrado"].map((status) => (<option key={status} value={status}>
                    {status}
                  </option>))}
              </select>
            </FormField>

            <FormField label="SLA aprovação" error={errors.sla_aprovacao?.message}>
              <input id="sla_aprovacao" {...register("sla_aprovacao")} className={formControlClassName}/>
            </FormField>

            <FormField label="Data de início" required error={errors.data_inicio?.message}>
              <input id="data_inicio" type="date" {...register("data_inicio")} className={formControlClassName}/>
            </FormField>

            <FormField label="Data final" error={errors.data_fim?.message}>
              <input id="data_fim" type="date" {...register("data_fim")} className={formControlClassName}/>
            </FormField>

            <FormField label="Valor mensal (R$)" required error={errors.valor_mensal?.message}>
              <input id="valor_mensal" type="number" step="0.01" {...register("valor_mensal")} className={formControlClassName}/>
            </FormField>

            <FormField label="Verba de anúncio (R$)" error={errors.verba_anuncio?.message}>
              <input id="verba_anuncio" type="number" step="0.01" {...register("verba_anuncio")} className={formControlClassName}/>
            </FormField>

            <FormField label="Duração mínima (meses)" error={errors.duracao_minima_meses?.message}>
              <input id="duracao_minima_meses" type="number" {...register("duracao_minima_meses")} className={formControlClassName}/>
            </FormField>

            <FormField label="Renovação automática" error={errors.renovacao?.message}>
              <label className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground/70">
                <input type="checkbox" {...register("renovacao")} className="accent-pink-500"/>
                Renovação habilitada
              </label>
            </FormField>
          </div>

          <div className="space-y-3">
            <DriveFolderLink
              url={selectedDriveUrl}
              label="Pasta raiz do cliente"
              description="O contrato salva automaticamente o link derivado do cliente. Este campo não é editável."
              loading={ensureDriveStructure.isPending}
              onCreate={selectedClient?.id && !selectedDriveUrl ? handleEnsureDrive : undefined}
              createLabel="Criar estrutura do Drive"
              emptyMessage={selectedClient ? "O cliente ainda não possui estrutura no Drive." : "Selecione um cliente para resolver a pasta."}
            />

            <FormField label="Observações do contrato" error={errors.observacoes?.message}>
              <textarea id="observacoes" rows={3} {...register("observacoes")} className={`${formControlClassName} resize-none`}/>
            </FormField>

            {/* Campo para inserir texto personalizado do contrato */}
            <FormField label="Texto do contrato personalizado" error={errors.contrato_texto_personalizado?.message}>
              <textarea id="contrato_texto_personalizado" rows={5} {...register("contrato_texto_personalizado")} placeholder="Insira aqui os termos, cláusulas e outras informações adicionais do contrato..." className={`${formControlClassName} resize-none`} />
            </FormField>
          </div>

          {selectedProduct ? (<div className="rounded-2xl border border-border bg-secondary p-4">
              <div className="mb-2 flex items-center gap-2 text-next-cyan">
                <FileText className="h-4 w-4"/>
                <p className="text-sm font-semibold">Resumo do plano selecionado</p>
              </div>

              <p className="text-sm text-foreground">{selectedProduct.nome_produto}</p>
              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                {selectedProduct.resumo_comercial || selectedProduct.entrega_padrao || "Sem resumo cadastrado."}
              </p>
            </div>) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {contrato?.id ? (<button type="button" onClick={() => setDeleteDialogOpen(true)} className="text-sm text-red-400 transition-colors hover:text-red-300" disabled={isBusy}>
                  Arquivar contrato
                </button>) : null}
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60"
                disabled={isBusy}
              >
                Cancelar
              </button>
              {/* Botão para imprimir contrato como PDF */}
              <button
                type="button"
                onClick={handlePrintContrato}
                className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-secondary/80"
                disabled={isBusy}
              >
                Imprimir PDF
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saveContrato.isPending ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar contrato?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Essa ação não poderá ser desfeita. O contrato será removido do Next OS.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-secondary text-foreground hover:bg-secondary/80">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 text-white hover:bg-red-500/90">
              {deleteContrato.isPending ? "Arquivando..." : "Arquivar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>);
}
