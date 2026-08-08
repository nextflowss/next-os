import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, Lock } from "lucide-react";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { SearchableSelect } from "@/components/shared/SearchableSelect";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@/components/ui/alert-dialog";
import { contratoFormSchema, getContratoDefaultValues, } from "@/features/os/contratos/contrato.schema";
import { ContractDocumentPanel } from "@/features/os/contratos/ContractDocumentPanel";
import { CONTRACT_TITLE_SUGGESTIONS, suggestedContractTitle } from "@/features/os/contratos/contract-titles";
import { useDeleteContratoMutation, useEnsureDriveStructureMutation, useSaveContratoMutation } from "@/hooks/next-os/useNextOS";
import { createFinancialScheduleForContract, getNextContractCode, normalizeContractCode } from "@/lib/nextos";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import {
  FORTNIGHT_PAYMENT_CONDITION,
  MONTHLY_PAYMENT_CONDITION,
  UPFRONT_PAYMENT_CONDITION,
} from "@/services/contratos/contract-financial-schedule";

const PAYMENT_PRESETS = [
  { id: "quinzenal", label: "Quinzenal ? 50% no ato e 50% em 15 dias", value: FORTNIGHT_PAYMENT_CONDITION, installments: 2 },
  { id: "mensal", label: "Mensal ? pagamento integral no vencimento", value: MONTHLY_PAYMENT_CONDITION, installments: 0 },
  { id: "avista", label: "? vista ? pagamento integral no ato", value: UPFRONT_PAYMENT_CONDITION, installments: 1 },
];

function paymentPresetFor(condition) {
  return PAYMENT_PRESETS.find((option) => option.value === condition)?.id || (condition ? "personalizado" : "");
}

function SectionHeading({ number, title, description }) {
  return (
    <div className="md:col-span-2 border-b border-border pb-2 pt-1">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-next-cyan">{number}. {title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

export function ContratoModal({ open, onOpenChange, contrato, clientes, catalogo }) {
    const { accessProfile, canPerform } = useAuth();
    const canSave = canPerform(contrato?.id ? "update" : "create", "Contrato");
    const canArchive = canPerform("archive", "Contrato");
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [generatedCode, setGeneratedCode] = useState(contrato?.codigo_contrato ?? "");
    const [driveOverrides, setDriveOverrides] = useState({});
    const [paymentPreset, setPaymentPreset] = useState(() => paymentPresetFor(getContratoDefaultValues(contrato).condicoes_pagamento));
    const saveContrato = useSaveContratoMutation();
    const deleteContrato = useDeleteContratoMutation();
    const ensureDriveStructure = useEnsureDriveStructureMutation();
    const { register, handleSubmit, formState: { errors }, reset, watch, setValue, getValues, } = useForm({
        resolver: zodResolver(contratoFormSchema),
        defaultValues: getContratoDefaultValues(contrato),
    });
    // Dep?nda apenas do id para evitar reset indevido por re-render com o mesmo objeto
    useEffect(() => {
        const defaults = getContratoDefaultValues(contrato);
        if (!defaults.responsavel_id && accessProfile?.id) defaults.responsavel_id = accessProfile.id;
        reset(defaults);
        setPaymentPreset(paymentPresetFor(defaults.condicoes_pagamento));
    }, [contrato?.id, accessProfile?.id, reset]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        let mounted = true;
        async function loadCode() {
            if (contrato?.id) {
                const normalized = normalizeContractCode(contrato.codigo_contrato ?? "");
                const code = normalized || await getNextContractCode();
                if (!mounted)
                    return;
                setGeneratedCode(code);
                setValue("codigo_contrato", code, { shouldDirty: false });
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
    const selectedProductId = watch("produto_catalogo_id");
    const selectedClientId = watch("cliente_id");
    const responsibleId = watch("responsavel_id");
    const portfolioChoice = watch("autorizacao_uso_portfolio");
    const intellectualPropertyChoice = watch("regra_propriedade_intelectual");
    const valueType = watch("tipo_valor");
    const paymentTerms = watch("condicoes_pagamento");
    const selectedProduct = useMemo(() => catalogo.find((item) => item.id === selectedProductId) ?? null, [catalogo, selectedProductId]);
    const selectedClient = useMemo(() => clientes.find((item) => item.id === selectedClientId) ?? null, [clientes, selectedClientId]);
    const selectedDriveClient = selectedClient ? { ...selectedClient, ...(driveOverrides[selectedClient.id] || {}) } : null;
    const selectedDriveUrl = selectedDriveClient?.driveFolderUrl
      || (selectedDriveClient?.driveFolderId ? `https://drive.google.com/drive/folders/${selectedDriveClient.driveFolderId}` : "");
    const showDueDay = paymentTerms !== FORTNIGHT_PAYMENT_CONDITION && valueType === "mensal";
    const showInstallments = paymentTerms !== FORTNIGHT_PAYMENT_CONDITION && (valueType === "total" || /parcel/i.test(paymentTerms || ""));
    const showAdBudget = selectedProduct?.tem_trafego === true;
    useEffect(() => {
        setValue("link_pasta_cliente", selectedDriveUrl, { shouldDirty: false });
    }, [selectedDriveUrl, setValue]);
    const applyProductDefaults = (productId) => {
        setValue("produto_catalogo_id", productId, { shouldDirty: true, shouldValidate: true });
        const product = catalogo.find((item) => item.id === productId);
        const currentValues = getValues();
        setValue("valor_mensal", Number(currentValues.valor_mensal || 0) || Number(product?.preco || 0), { shouldDirty: true });
        setValue("duracao_minima_meses", Number(currentValues.duracao_minima_meses || 0) || Number(product?.minimo_meses || 0), { shouldDirty: true });
        setValue("sla_aprovacao", currentValues.sla_aprovacao || product?.aprovacao || "", {
            shouldDirty: true,
        });
        if (!currentValues.tipo_valor && product) {
            setValue("tipo_valor", ["recorrencia", "assinatura"].includes(product.tipo_contrato) ? "mensal" : "total", { shouldDirty: true });
        }
        if (!currentValues.condicoes_pagamento && product?.regra_financeira) {
            const registeredRules = {
                assinatura_mensal: "Pagamento mensal conforme o vencimento cadastrado.",
                "50_50": FORTNIGHT_PAYMENT_CONDITION,
                a_vista: "Pagamento integral no in?cio.",
            };
            const condition = registeredRules[product.regra_financeira] || "";
            setValue("condicoes_pagamento", condition, { shouldDirty: true });
            setPaymentPreset(paymentPresetFor(condition));
            setValue("numero_parcelas", product.regra_financeira === "50_50" ? 2 : product.regra_financeira === "a_vista" ? 1 : 0, { shouldDirty: true });
        }
        if (!currentValues.nome_contrato && product) {
            setValue("nome_contrato", suggestedContractTitle(product), {
                shouldDirty: true,
                shouldValidate: true,
            });
        }
    };
    const handlePaymentPresetChange = (presetId) => {
        setPaymentPreset(presetId);
        if (presetId === "personalizado") {
            if (PAYMENT_PRESETS.some((option) => option.value === getValues("condicoes_pagamento"))) {
                setValue("condicoes_pagamento", "", { shouldDirty: true, shouldValidate: true });
            }
            return;
        }
        const preset = PAYMENT_PRESETS.find((option) => option.id === presetId);
        setValue("condicoes_pagamento", preset?.value || "", { shouldDirty: true, shouldValidate: true });
        setValue("numero_parcelas", preset?.installments || 0, { shouldDirty: true });
    };
    const onSubmit = handleSubmit(async (values) => {
        if (!canSave) return;
        const { id: _id, ...rawPayload } = values;
        const payload = {
            ...rawPayload,
            renovacao: rawPayload.regra_renovacao === "automatica",
            link_pasta_cliente: selectedDriveUrl,
        };
        const saved = await saveContrato.mutateAsync({ id: contrato?.id, data: payload });
        if (!isEditing && saved?.id) {
            const client = clientes.find((c) => c.id === values.cliente_id);
            const product = catalogo.find((p) => p.id === values.produto_catalogo_id);
            const financialResult = await createFinancialScheduleForContract({
                contract: { ...payload, id: saved.id },
                client,
                product,
            });
            if (!financialResult.automatic) {
                toast.warning(`Contrato salvo sem cobran?as autom?ticas. ${financialResult.reason}`);
            }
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
    const clienteBloqueado = Boolean(contrato?.id) || !canSave;
    const clienteOptions = clientes
        .slice()
        .sort((a, b) => a.nome.localeCompare(b.nome))
        .map((clienteItem) => ({
        value: clienteItem.id,
        label: clienteItem.nome,
        description: [clienteItem.cidade, clienteItem.estado].filter(Boolean).join(" ? ") || clienteItem.email || "Sem complemento",
        keywords: [clienteItem.nome_fantasia || "", clienteItem.razao_social || "", clienteItem.telefone_whatsapp || ""],
    }));
    const produtoOptions = catalogo
        .slice()
        .sort((a, b) => a.nome_produto.localeCompare(b.nome_produto))
        .map((produto) => ({
        value: produto.id,
        label: produto.nome_produto,
        description: [produto.linha, produto.faixa_preco_publica || produto.preco_publico_resumo].filter(Boolean).join(" ? "),
    }));
    return (<>
      <BaseModal open={open} onOpenChange={onOpenChange} title={!canSave ? "Visualizar contrato" : contrato?.id ? "Editar contrato" : "Novo contrato"} description={!canSave ? "Consulta de dados e hist?rico documental" : "Fluxo comercial ? operacional do Next OS"} className="max-w-3xl">
        <form onSubmit={onSubmit} className="max-h-[75vh] space-y-6 overflow-y-auto pr-1" noValidate>
          {!canSave ? <p className="rounded-xl border border-next-purple/20 bg-next-purple/5 p-3 text-xs text-muted-foreground">Modo leitura: os dados do contrato n?o podem ser alterados.</p> : null}
          <div className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3">
            <Lock className="h-4 w-4 shrink-0 text-next-cyan"/>
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground">C?digo gerado automaticamente</p>
              <p className="truncate text-xs text-muted-foreground">{generatedCode || watch("codigo_contrato") || "Ser? definido ao salvar."}</p>
            </div>
          </div>
          <fieldset disabled={!canSave} className="contents">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SectionHeading number="1" title="Identifica??o" description="Cliente, plano e tipo de instrumento contratual."/>

            <FormField label="Cliente" required error={errors.cliente_id?.message} className="md:col-span-2">
              <SearchableSelect value={selectedClientId} onChange={(value) => setValue("cliente_id", value, { shouldDirty: true, shouldValidate: true })} options={clienteOptions} placeholder="Buscar cliente..." searchPlaceholder="Digite o nome do cliente..." emptyText="Nenhum cliente encontrado." disabled={clienteBloqueado}/>
              {clienteBloqueado ? <p className="mt-1 text-xs text-muted-foreground">Cliente bloqueado ap?s a cria??o do contrato.</p> : null}
            </FormField>

            <FormField label="Plano / produto" required error={errors.produto_catalogo_id?.message} className="md:col-span-2">
              <SearchableSelect value={selectedProductId} onChange={applyProductDefaults} options={produtoOptions} placeholder="Buscar produto..." searchPlaceholder="Digite o nome do produto..." emptyText="Nenhum produto encontrado."/>
            </FormField>

            <FormField label="Nome do contrato" required error={errors.nome_contrato?.message} className="md:col-span-2">
              <input id="nome_contrato" list="contract-title-suggestions" {...register("nome_contrato")} placeholder="Escolha uma sugest?o ou escreva o t?tulo acordado" className={formControlClassName}/>
              <datalist id="contract-title-suggestions">
                {CONTRACT_TITLE_SUGGESTIONS.map((title) => <option key={title} value={title}/>) }
              </datalist>
              <p className="mt-1 text-xs text-muted-foreground">O t?tulo ? edit?vel e n?o altera o plano nem o escopo contratado.</p>
            </FormField>

            <div className="md:col-span-2 rounded-2xl border border-border bg-secondary/40 p-4">
              <ResponsibleUserSelect
                resource="Contrato"
                value={responsibleId}
                onChange={(value) => setValue("responsavel_id", value, { shouldDirty: true, shouldValidate: true })}
                required
                disabled={!canSave || isBusy}
                label="Respons?vel pelo contrato"
              />
              {errors.responsavel_id?.message ? <p className="mt-1 text-xs text-red-400">{errors.responsavel_id.message}</p> : null}
              <p className="mt-2 text-xs text-muted-foreground">Por padr?o, o contrato fica com quem o cadastra. Um administrador pode repassar a responsabilidade depois.</p>
            </div>

            <SectionHeading number="2" title="Vig?ncia e valor" description="Per?odo contratado e valor comercial acordado."/>

            <FormField label="Data de in?cio" required error={errors.data_inicio?.message}>
              <input id="data_inicio" type="date" {...register("data_inicio")} className={formControlClassName}/>
            </FormField>

            <FormField label="Data final" error={errors.data_fim?.message}>
              <input id="data_fim" type="date" {...register("data_fim")} className={formControlClassName}/>
            </FormField>

            <FormField label="Valor mensal (R$)" required error={errors.valor_mensal?.message}>
              <input id="valor_mensal" type="number" step="0.01" {...register("valor_mensal")} className={formControlClassName}/>
            </FormField>

            <FormField label="Natureza do valor" required error={errors.tipo_valor?.message}>
              <select {...register("tipo_valor")} className={formControlClassName}>
                <option value="">Selecione...</option>
                <option value="mensal">Valor mensal</option>
                <option value="total">Valor total</option>
              </select>
            </FormField>

            {showAdBudget ? <FormField label="Verba de an?ncio (R$)" error={errors.verba_anuncio?.message}>
              <input id="verba_anuncio" type="number" step="0.01" {...register("verba_anuncio")} className={formControlClassName}/>
            </FormField> : null}

            <SectionHeading number="3" title="Recebimento" description="Como e quando a NEXT receber? o valor contratado."/>

            <FormField label="Forma de pagamento" required error={errors.forma_pagamento?.message}>
              <select {...register("forma_pagamento")} className={formControlClassName}>
                <option value="">Selecione...</option>
                <option value="pix">PIX</option>
                <option value="boleto">Boleto</option>
                <option value="cartao">Cart?o</option>
                <option value="dinheiro">Dinheiro</option>
                <option value="transferencia">Transfer?ncia</option>
                <option value="outro">Outro</option>
              </select>
            </FormField>

            <FormField label="Frequ?ncia de recebimento" required error={errors.condicoes_pagamento?.message}>
              <select value={paymentPreset} onChange={(event) => handlePaymentPresetChange(event.target.value)} className={formControlClassName}>
                <option value="">Selecione...</option>
                {PAYMENT_PRESETS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                <option value="personalizado">Condi??o personalizada</option>
              </select>
            </FormField>

            {paymentPreset !== "personalizado" ? <input type="hidden" {...register("condicoes_pagamento")}/> : null}

            {paymentPreset === "quinzenal" ? (
              <div className="md:col-span-2 rounded-xl border border-next-cyan/20 bg-next-cyan/5 px-4 py-3">
                <p className="text-sm font-medium text-foreground">Recebimento conclu?do em at? 15 dias</p>
                <p className="mt-1 text-xs text-muted-foreground">O sistema registra 50% na data de in?cio e os 50% restantes quinze dias depois.</p>
              </div>
            ) : null}

            {paymentPreset === "personalizado" ? <FormField label="Condi??o personalizada" required error={errors.condicoes_pagamento?.message} className="md:col-span-2">
              <textarea rows={2} {...register("condicoes_pagamento")} placeholder="Descreva exatamente quando cada pagamento ser? recebido." className={`${formControlClassName} resize-none`}/>
            </FormField> : null}

            {showDueDay ? <FormField label="Dia de vencimento" error={errors.dia_vencimento?.message}>
              <input type="number" min="0" max="31" {...register("dia_vencimento")} className={formControlClassName}/>
            </FormField> : null}

            {showInstallments ? <FormField label="N?mero de parcelas" error={errors.numero_parcelas?.message}>
              <input type="number" min="0" {...register("numero_parcelas")} className={formControlClassName}/>
            </FormField> : null}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SectionHeading number="4" title="Termos e autoriza??es" description="Regras jur?dicas e limites espec?ficos do contrato."/>

            <FormField label="Regra de renova??o" required error={errors.regra_renovacao?.message} className="md:col-span-2">
              <select {...register("regra_renovacao")} className={formControlClassName}>
                <option value="">Selecione explicitamente...</option>
                <option value="sem_renovacao">Sem renova??o autom?tica</option>
                <option value="mediante_novo_acordo">Somente mediante novo acordo</option>
                <option value="automatica">Renova??o autom?tica</option>
              </select>
            </FormField>

            <FormField label="Escopo customizado" error={errors.escopo_personalizado?.message} className="md:col-span-2">
              <textarea rows={4} {...register("escopo_personalizado")} placeholder="Preencha apenas se o acordado for diferente do plano selecionado." className={`${formControlClassName} resize-none`} />
            </FormField>

              <FormField label="Uso em portf?lio" required error={errors.autorizacao_uso_portfolio?.message} className="md:col-start-1">
                <select {...register("autorizacao_uso_portfolio")} className={formControlClassName}>
                  <option value="">Selecione explicitamente...</option>
                  <option value="autorizado">Autorizado</option>
                  <option value="nao_autorizado">N?o autorizado</option>
                  <option value="personalizado">Personalizado</option>
                </select>
              </FormField>
              <FormField label="Propriedade intelectual" required error={errors.regra_propriedade_intelectual?.message}>
                <select {...register("regra_propriedade_intelectual")} className={formControlClassName}>
                  <option value="">Selecione explicitamente...</option>
                  <option value="licenca_uso">Licen?a de uso ap?s quita??o</option>
                  <option value="cessao_apos_pagamento">Cess?o dos entreg?veis finais ap?s quita??o</option>
                  <option value="personalizado">Personalizado</option>
                </select>
              </FormField>

            {portfolioChoice === "personalizado" ? (
              <FormField label="Texto personalizado de portf?lio" required error={errors.texto_personalizado_uso_portfolio?.message} className="md:col-span-2">
                <textarea rows={3} {...register("texto_personalizado_uso_portfolio")} className={`${formControlClassName} resize-none`}/>
              </FormField>
            ) : null}

            {intellectualPropertyChoice === "personalizado" ? (
              <FormField label="Texto personalizado de propriedade intelectual" required error={errors.texto_personalizado_propriedade_intelectual?.message} className="md:col-span-2">
                <textarea rows={3} {...register("texto_personalizado_propriedade_intelectual")} className={`${formControlClassName} resize-none`}/>
              </FormField>
            ) : null}

            <details className="group rounded-2xl border border-border bg-secondary md:col-span-2">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-foreground">
                Dados adicionais
                <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180"/>
              </summary>
              <div className="space-y-3 border-t border-border p-4">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <FormField label="Status" error={errors.status_contrato?.message}>
                    <select id="status_contrato" {...register("status_contrato")} className={formControlClassName}>
                      {["proposta", "ativo", "pausado", "encerrado"].map((status) => (<option key={status} value={status}>
                          {status}
                        </option>))}
                    </select>
                  </FormField>
                  <FormField label="SLA de aprova??o" error={errors.sla_aprovacao?.message}>
                    <input id="sla_aprovacao" {...register("sla_aprovacao")} className={formControlClassName}/>
                  </FormField>
                  <FormField label="Dura??o m?nima (meses)" error={errors.duracao_minima_meses?.message}>
                    <input id="duracao_minima_meses" type="number" {...register("duracao_minima_meses")} className={formControlClassName}/>
                  </FormField>
                </div>

                <DriveFolderLink
                  url={selectedDriveUrl}
                  label="Pasta raiz do cliente"
                  description="Link derivado automaticamente do cadastro do cliente."
                  loading={ensureDriveStructure.isPending}
                  onCreate={selectedClient?.id && !selectedDriveUrl ? handleEnsureDrive : undefined}
                  createLabel="Criar estrutura do Drive"
                  emptyMessage={selectedClient ? "O cliente ainda n?o possui estrutura no Drive." : "Selecione um cliente para resolver a pasta."}
                />

                <FormField label="Observa??es internas" error={errors.observacoes?.message}>
                  <textarea id="observacoes" rows={3} {...register("observacoes")} className={`${formControlClassName} resize-none`}/>
                </FormField>

                <FormField label="Texto legado" error={errors.contrato_texto_personalizado?.message}>
                  <textarea id="contrato_texto_personalizado" rows={3} {...register("contrato_texto_personalizado")} placeholder="Mantido apenas para compatibilidade com contratos antigos." className={`${formControlClassName} resize-none`} />
                  <p className="mt-1 text-xs text-amber-400">N?o ? usado como cl?usula no PDF determin?stico.</p>
                </FormField>
              </div>
            </details>
          </div>
          </fieldset>

          {contrato?.id ? <ContractDocumentPanel contractId={contrato.id} /> : (
            <p className="rounded-xl border border-border bg-secondary p-3 text-xs text-muted-foreground">Salve o contrato antes de gerar a pr?via ou emitir uma vers?o.</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {contrato?.id && canArchive ? (<button type="button" onClick={() => setDeleteDialogOpen(true)} className="text-sm text-red-400 transition-colors hover:text-red-300" disabled={isBusy}>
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
                {canSave ? "Cancelar" : "Fechar"}
              </button>
              {canSave ? <button
                type="submit"
                disabled={isBusy}
                className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saveContrato.isPending ? "Salvando..." : "Salvar"}
              </button> : null}
            </div>
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar contrato?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Essa a??o n?o poder? ser desfeita. O contrato ser? removido do Next OS.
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

