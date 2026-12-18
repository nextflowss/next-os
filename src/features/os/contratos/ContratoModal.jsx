import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, Lock } from "lucide-react";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { SearchableSelect } from "@/components/shared/SearchableSelect";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@/components/ui/alert-dialog";
import { contratoFormSchema, getContratoDefaultValues, } from "@/features/os/contratos/contrato.schema";
import { appParams } from "@/lib/app-params";
import { NativeContractNote } from "@/features/os/contratos/NativeContractNote";
import { ContractDocumentPanel } from "@/features/os/contratos/ContractDocumentPanel";
import { CONTRACT_TITLE_SUGGESTIONS, suggestedContractTitle } from "@/features/os/contratos/contract-titles";
import { buildContractClientOption } from "@/features/os/contratos/client-option";
import { useDeleteContratoMutation, useEnsureDriveStructureMutation, useSaveContratoMutation } from "@/hooks/next-os/useNextOS";
import { getContractDeleteEligibility } from "@/services/contratos/contract-delete-eligibility";
import { calculateContractEndDate } from "@/services/contratos/contract-term";
import { getNextContractCode, normalizeContractCode } from "@/lib/nextos";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import {
  FORTNIGHT_PAYMENT_CONDITION,
  MONTHLY_PAYMENT_CONDITION,
  UPFRONT_PAYMENT_CONDITION,
  POSTPAID_PAYMENT_CONDITION,
} from "@/services/contratos/contract-financial-schedule";

const PAYMENT_PRESETS = [
  { id: "quinzenal", label: "Quinzenal — 50% no ato e 50% em 15 dias", value: FORTNIGHT_PAYMENT_CONDITION, installments: 2 },
  { id: "mensal", label: "Mensal — pagamento integral no vencimento", value: MONTHLY_PAYMENT_CONDITION, installments: 0 },
  { id: "avista", label: "À vista — pagamento integral no ato", value: UPFRONT_PAYMENT_CONDITION, installments: 1 },
  { id: "pospago", label: "Pós-pago — pagamento integral no fim do contrato", value: POSTPAID_PAYMENT_CONDITION, installments: 1 },
];

function paymentPresetFor(condition) {
  return PAYMENT_PRESETS.find((option) => option.value === condition)?.id || (condition ? "personalizado" : "");
}

function hasManualEndDate(values = {}) {
  const currentEnd = String(values?.data_fim || "");
  if (!currentEnd) return false;
  const calculated = calculateContractEndDate(values?.data_inicio, Number(values?.duracao_minima_meses));
  return Boolean(calculated && calculated !== currentEnd);
}

function SectionHeading({ number, title, description }) {
  return (
    <div className="md:col-span-2 border-b border-border/80 pb-2 pt-1">
      <div className="flex items-center gap-2">
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-next-cyan/10 px-1 text-[10px] font-bold text-next-cyan">{number}</span>
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-foreground/90">{title}</p>
      </div>
      {description ? <p className="mt-1 hidden text-[11px] text-muted-foreground sm:block">{description}</p> : null}
    </div>
  );
}

export function ContratoModal({ open, onOpenChange, contrato, clientes, catalogo, draftContext = null }) {
    const savingRef = useRef(false);
    const draftClientId = draftContext?.clientId || "";
    const draftProposalId = draftContext?.proposalId || "";
    const sourceProposalCode = contrato?.codigo_proposta_origem || draftContext?.proposalCode || "";
    const { canPerform, empresaId } = useAuth();
    const nativeNote = appParams.nativeSession === true && import.meta.env.VITE_NEXTOS_CONTRACT_NOTE_PREVIEW === "true" && Boolean(contrato?.id);
    const noteSavingRef = useRef(false);
    const isClosed = contrato?.status_contrato === "encerrado";
    const canSave = !isClosed && canPerform(contrato?.id ? "update" : "create", "Contrato");
    const canDelete = isClosed && canPerform("delete", "Contrato");
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [deleteEligibility, setDeleteEligibility] = useState({ loading: false, eligible: false, blockers: [], reason: "" });
    const [generatedCode, setGeneratedCode] = useState(contrato?.codigo_contrato ?? "");
    const [driveOverrides, setDriveOverrides] = useState({});
    const [paymentPreset, setPaymentPreset] = useState(() => paymentPresetFor(getContratoDefaultValues(contrato).condicoes_pagamento));
    const [endDateManuallyEdited, setEndDateManuallyEdited] = useState(() => hasManualEndDate(getContratoDefaultValues(contrato)));
    const saveContrato = useSaveContratoMutation();
    const deleteContrato = useDeleteContratoMutation();
    const ensureDriveStructure = useEnsureDriveStructureMutation();
    const { register, handleSubmit, formState: { errors, isDirty }, reset, watch, setValue, getValues, trigger, } = useForm({
        resolver: zodResolver(contratoFormSchema),
        defaultValues: getContratoDefaultValues(contrato),
    });
    // Depênda apenas do id para evitar reset indevido por re-render com o mesmo objeto
    useEffect(() => {
        const defaults = getContratoDefaultValues(contrato);
        if (!contrato?.id && draftClientId) defaults.cliente_id = draftClientId;
        reset(defaults);
        setPaymentPreset(paymentPresetFor(defaults.condicoes_pagamento));
        setEndDateManuallyEdited(hasManualEndDate(defaults));
    }, [contrato?.id, draftClientId, draftProposalId, reset]); // eslint-disable-line react-hooks/exhaustive-deps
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
    useEffect(() => {
        let mounted = true;
        if (!open || !contrato?.id || !isClosed || !canDelete) {
            setDeleteEligibility({ loading: false, eligible: false, blockers: [], reason: "" });
            return () => { mounted = false; };
        }
        setDeleteEligibility((current) => ({ ...current, loading: true }));
        getContractDeleteEligibility(contrato.id)
          .then((result) => {
            if (!mounted) return;
            setDeleteEligibility({ loading: false, ...result });
          })
          .catch(() => {
            if (!mounted) return;
            setDeleteEligibility({ loading: false, eligible: false, blockers: [], reason: "Não foi possível verificar com segurança se este contrato pode ser excluído." });
          });
        return () => { mounted = false; };
    }, [canDelete, contrato?.id, isClosed, open]);
    const isEditing = Boolean(contrato?.id);
    const selectedProductId = watch("produto_catalogo_id");
    const selectedClientId = watch("cliente_id");
    const contractStartDate = watch("data_inicio");
    const contractDurationMonths = watch("duracao_minima_meses");
    const contractEndDate = watch("data_fim");
    useEffect(() => {
        if (!open || !canSave || endDateManuallyEdited) return;
        const calculated = calculateContractEndDate(contractStartDate, Number(contractDurationMonths));
        if (!calculated) return;
        setValue("data_fim", calculated, { shouldDirty: true, shouldValidate: true });
    }, [canSave, contractDurationMonths, contractStartDate, endDateManuallyEdited, open, setValue]);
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
        setValue("custo_interno", Number(product?.custo_interno || 0), { shouldDirty: true });
        const productMinimumMonths = Number(product?.minimo_meses || 0);
        const durationMonths = Number(currentValues.duracao_minima_meses || 0) || productMinimumMonths;
        setValue("duracao_minima_meses", durationMonths, { shouldDirty: true });
        if (!endDateManuallyEdited) {
            const calculatedEnd = calculateContractEndDate(currentValues.data_inicio, durationMonths);
            if (calculatedEnd) setValue("data_fim", calculatedEnd, { shouldDirty: true, shouldValidate: true });
        }
        setValue("sla_aprovacao", currentValues.sla_aprovacao || product?.aprovacao || "", {
            shouldDirty: true,
        });
        if ((!contrato?.id || !currentValues.tipo_valor) && product) {
            setValue("tipo_valor", product.categoria_produto === "recorrente" || ["recorrencia", "assinatura"].includes(product.tipo_contrato) ? "mensal" : "total", { shouldDirty: true });
        }
        if (!currentValues.condicoes_pagamento && product?.regra_financeira) {
            const registeredRules = {
                assinatura_mensal: "Pagamento mensal conforme o vencimento cadastrado.",
                "50_50": FORTNIGHT_PAYMENT_CONDITION,
                a_vista: "Pagamento integral no início.",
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
    const recalculateEndDate = () => {
        const calculated = calculateContractEndDate(getValues("data_inicio"), Number(getValues("duracao_minima_meses")));
        if (!calculated) return;
        setEndDateManuallyEdited(false);
        setValue("data_fim", calculated, { shouldDirty: true, shouldValidate: true });
    };
    const buildContractPayload = (values) => {
        const { id: _id, ...rawPayload } = values;
        return {
            ...rawPayload,
            ...(!contrato?.id ? { status_contrato: "proposta", ...(draftProposalId ? { proposta_conversa_id: draftProposalId, cliente_id: draftClientId } : {}) } : {}),
            renovacao: rawPayload.regra_renovacao === "automatica",
            link_pasta_cliente: selectedDriveUrl,
        };
    };
    const syncFormFromSavedContract = (saved) => {
        if (!saved?.id) return;
        const defaults = getContratoDefaultValues(saved);
        reset(defaults);
        setGeneratedCode(saved.codigo_contrato || generatedCode);
        setPaymentPreset(paymentPresetFor(defaults.condicoes_pagamento));
        setEndDateManuallyEdited(hasManualEndDate(defaults));
    };
    const saveBeforeDocumentAction = async () => {
        if (!canSave || !contrato?.id || !isDirty) return true;
        const valid = await trigger();
        if (!valid) {
            toast.error("Revise os campos destacados antes de gerar o documento.");
            return false;
        }
        try {
            const saved = await saveContrato.mutateAsync({
                id: contrato.id,
                data: buildContractPayload(getValues()),
                silent: true,
            });
            syncFormFromSavedContract(saved);
            return true;
        } catch {
            return false;
        }
    };
    const onSubmit = handleSubmit(async (values) => {
        if (!canSave || savingRef.current || noteSavingRef.current) return;
        savingRef.current = true;
        try {
            const saved = await saveContrato.mutateAsync({ id: contrato?.id, data: buildContractPayload(values) });
            if (!saved?.id) throw new Error("Contrato não confirmado.");
            if (!isEditing) {
                toast.success("Contrato salvo como proposta. Use Ativar contrato para preparar Financeiro e Operação.");
                reset(getContratoDefaultValues(undefined));
            }
            onOpenChange(false);
        } catch { /* O hook informa a falha. Mantém campos e origem para corrigir/repetir. */ }
        finally { savingRef.current = false; }
    });
    const handleEnsureDrive = async () => {
        if (!selectedClient?.id) return;
        const result = await ensureDriveStructure.mutateAsync({ clienteId: selectedClient.id });
        setDriveOverrides((current) => ({ ...current, [selectedClient.id]: result?.cliente || {} }));
    };
    const handleDelete = () => {
        if (!contrato?.id)
            return;
        setDeleteDialogOpen(false);
        onOpenChange(false);
        void deleteContrato.mutateAsync({ id: contrato.id, clientId: contrato.cliente_id })
            .catch(() => onOpenChange(true));
    };
    const isBusy = saveContrato.isPending || deleteContrato.isPending;
    const clienteBloqueado = Boolean(contrato?.id) || Boolean(draftProposalId) || !canSave;
    const clienteOptions = clientes
        .slice()
        .sort((a, b) => {
            const byName = String(a.nome || "").localeCompare(String(b.nome || ""));
            if (byName !== 0) return byName;
            return String(a.nome_fantasia || a.razao_social || "").localeCompare(String(b.nome_fantasia || b.razao_social || ""));
        })
        .map(buildContractClientOption);
    const produtoOptions = catalogo
        .slice()
        .sort((a, b) => a.nome_produto.localeCompare(b.nome_produto))
        .map((produto) => ({
        value: produto.id,
        label: produto.nome_produto,
        description: [produto.linha, produto.faixa_preco_publica || produto.preco_publico_resumo].filter(Boolean).join(" • "),
    }));
    return (<>
      <BaseModal
        open={open}
        onOpenChange={(nextOpen) => { if (!savingRef.current && !noteSavingRef.current) onOpenChange(nextOpen); }}
        title={!canSave ? "Visualizar contrato" : contrato?.id ? "Editar contrato" : "Novo contrato"}
        description={!canSave ? "Consulta e histórico do contrato" : undefined}
        className="max-w-3xl"
        scroll={false}
      >
        <form onSubmit={onSubmit} className="flex h-full min-h-0 flex-col overflow-hidden" noValidate>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain pr-1 pb-4">
          {open && nativeNote && empresaId && canPerform("update", "Contrato") && !isClosed ? (
            <NativeContractNote key={JSON.stringify([empresaId, contrato.id])} empresaId={empresaId} id={contrato.id}
              savingRef={noteSavingRef} onSaved={(value) => {
                setValue("observacoes", value, { shouldDirty: false });
              }} />
          ) : null}
          {!canSave ? <p className="rounded-xl border border-next-purple/20 bg-next-purple/5 p-3 text-xs text-muted-foreground">Modo leitura</p> : null}
          <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-secondary/70 px-3 py-2">
            <Lock className="h-3.5 w-3.5 shrink-0 text-next-cyan"/>
            <span className="shrink-0 text-[11px] font-medium text-muted-foreground">Código</span>
            <span className="min-w-0 truncate text-[11px] font-semibold text-foreground">{generatedCode || watch("codigo_contrato") || "Ao salvar"}</span>
          </div>
          {sourceProposalCode ? <p className="rounded-lg border border-border bg-secondary/40 p-3 text-xs text-muted-foreground">Proposta de origem: <strong className="text-foreground">{sourceProposalCode}</strong>. Revise serviço, valor, condições e prazos antes de salvar.</p> : null}
          <fieldset disabled={!canSave || saveContrato.isPending} className="contents">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SectionHeading number="1" title="Identificação" description="Cliente, plano e tipo de instrumento contratual."/>

            <FormField label="Cliente" required error={errors.cliente_id?.message} className="md:col-span-2">
              <SearchableSelect value={selectedClientId} onChange={(value) => setValue("cliente_id", value, { shouldDirty: true, shouldValidate: true })} options={clienteOptions} placeholder="Buscar cliente..." searchPlaceholder="Digite o nome do cliente..." emptyText="Nenhum cliente encontrado." disabled={clienteBloqueado}/>
              {clienteBloqueado ? <p className="mt-1 text-xs text-muted-foreground">{draftProposalId ? "Cliente confirmado na proposta de origem." : "Cliente bloqueado após a criação do contrato."}</p> : null}
            </FormField>

            <FormField label="Plano / produto" required error={errors.produto_catalogo_id?.message} className="md:col-span-2">
              <SearchableSelect value={selectedProductId} onChange={applyProductDefaults} options={produtoOptions} placeholder="Buscar produto..." searchPlaceholder="Digite o nome do produto..." emptyText="Nenhum produto encontrado."/>
            </FormField>

            <FormField label="Nome do contrato" required error={errors.nome_contrato?.message} className="md:col-span-2">
              <input id="nome_contrato" list="contract-title-suggestions" {...register("nome_contrato")} placeholder="Escolha uma sugestão ou escreva o título acordado" className={formControlClassName}/>
              <datalist id="contract-title-suggestions">
                {CONTRACT_TITLE_SUGGESTIONS.map((title) => <option key={title} value={title}/>) }
              </datalist>

            </FormField>

            <SectionHeading number="2" title="Vigência e valor" description="Período contratado e valor comercial acordado."/>

            <FormField label="Data de início" required error={errors.data_inicio?.message}>
              <input id="data_inicio" type="date" {...register("data_inicio")} className={formControlClassName}/>
            </FormField>

            <FormField label="Duração (meses)" error={errors.duracao_minima_meses?.message}>
              <input id="duracao_minima_meses" type="number" min="1" step="1" {...register("duracao_minima_meses")} className={formControlClassName}/>

            </FormField>

            <FormField label="Data final" error={errors.data_fim?.message} className="md:col-span-2">
              <input
                id="data_fim"
                type="date"
                {...register("data_fim", { onChange: () => setEndDateManuallyEdited(true) })}
                className={formControlClassName}
              />
              <div className="mt-1.5 flex items-center justify-end gap-2">
                {endDateManuallyEdited ? (
                  <>
                    <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">Manual</span>
                    <button type="button" onClick={recalculateEndDate} className="text-[11px] font-semibold text-next-cyan hover:underline">
                      Recalcular
                    </button>
                  </>
                ) : contractEndDate ? (
                  <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">Automática</span>
                ) : null}
              </div>
            </FormField>

            <FormField label="Valor mensal (R$)" required error={errors.valor_mensal?.message}>
              <input id="valor_mensal" type="number" step="0.01" {...register("valor_mensal")} className={formControlClassName}/>
            </FormField>

            <FormField label="Custo interno (R$)" error={errors.custo_interno?.message}>
              <input id="custo_interno" type="number" min="0" step="0.01" {...register("custo_interno")} className={formControlClassName}/>

            </FormField>

            <FormField label="Natureza do valor" required error={errors.tipo_valor?.message}>
              <select {...register("tipo_valor")} className={formControlClassName}>
                <option value="">Selecione...</option>
                <option value="mensal">Valor mensal</option>
                <option value="total">Valor total</option>
              </select>
            </FormField>

            {showAdBudget ? <FormField label="Verba de anúncio (R$)" error={errors.verba_anuncio?.message}>
              <input id="verba_anuncio" type="number" step="0.01" {...register("verba_anuncio")} className={formControlClassName}/>
            </FormField> : null}

            <SectionHeading number="3" title="Recebimento" description="Como e quando a NEXT receberá o valor contratado."/>

            <FormField label="Forma de pagamento" required error={errors.forma_pagamento?.message}>
              <select {...register("forma_pagamento")} className={formControlClassName}>
                <option value="">Selecione...</option>
                <option value="pix">PIX</option>
                <option value="boleto">Boleto</option>
                <option value="cartao">Cartão</option>
                <option value="dinheiro">Dinheiro</option>
                <option value="transferencia">Transferência</option>
                <option value="outro">Outro</option>
              </select>
            </FormField>

            <FormField label="Frequência de recebimento" required error={errors.condicoes_pagamento?.message}>
              <select value={paymentPreset} onChange={(event) => handlePaymentPresetChange(event.target.value)} className={formControlClassName}>
                <option value="">Selecione...</option>
                {PAYMENT_PRESETS.filter(option => option.id !== "pospago" || valueType === "total" || paymentPreset === "pospago").map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                <option value="personalizado">Condição personalizada</option>
              </select>
            </FormField>

            {paymentPreset !== "personalizado" ? <input type="hidden" {...register("condicoes_pagamento")}/> : null}

            {paymentPreset === "pospago" ? <p className="md:col-span-2 text-xs text-muted-foreground">Uma cobrança com vencimento na data final registrada. Não confirma pagamento nem entrega automaticamente.</p> : null}
            {paymentPreset === "quinzenal" ? (
              <div className="md:col-span-2 rounded-lg border border-next-cyan/15 bg-next-cyan/5 px-3 py-2 text-[11px] text-muted-foreground">
                50% na data de início + 50% em 15 dias.
              </div>
            ) : null}

            {paymentPreset === "personalizado" ? <FormField label="Condição personalizada" required error={errors.condicoes_pagamento?.message} className="md:col-span-2">
              <textarea rows={2} {...register("condicoes_pagamento")} placeholder="Descreva exatamente quando cada pagamento será recebido." className={`${formControlClassName} resize-none`}/>
            </FormField> : null}

            {showDueDay ? <FormField label="Dia de vencimento" error={errors.dia_vencimento?.message}>
              <input type="number" min="0" max="31" {...register("dia_vencimento")} className={formControlClassName}/>
            </FormField> : null}

            {showInstallments ? <FormField label="Número de parcelas" error={errors.numero_parcelas?.message}>
              <input type="number" min="0" {...register("numero_parcelas")} className={formControlClassName}/>
            </FormField> : null}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SectionHeading number="4" title="Termos e autorizações" description="Regras jurídicas e limites específicos do contrato."/>

            <FormField label="Regra de renovação" required error={errors.regra_renovacao?.message} className="md:col-span-2">
              <select {...register("regra_renovacao")} className={formControlClassName}>
                <option value="">Selecione explicitamente...</option>
                <option value="sem_renovacao">Sem renovação automática</option>
                <option value="mediante_novo_acordo">Somente mediante novo acordo</option>
                <option value="automatica">Renovação automática</option>
              </select>
            </FormField>

            <FormField label="Escopo customizado" error={errors.escopo_personalizado?.message} className="md:col-span-2">
              <textarea rows={4} {...register("escopo_personalizado")} placeholder="Preencha apenas se o acordado for diferente do plano selecionado." className={`${formControlClassName} resize-none`} />
            </FormField>

              <FormField label="Uso em portfólio" required error={errors.autorizacao_uso_portfolio?.message} className="md:col-start-1">
                <select {...register("autorizacao_uso_portfolio")} className={formControlClassName}>
                  <option value="">Selecione explicitamente...</option>
                  <option value="autorizado">Autorizado</option>
                  <option value="nao_autorizado">Não autorizado</option>
                  <option value="personalizado">Personalizado</option>
                </select>
              </FormField>
              <FormField label="Propriedade intelectual" required error={errors.regra_propriedade_intelectual?.message}>
                <select {...register("regra_propriedade_intelectual")} className={formControlClassName}>
                  <option value="">Selecione explicitamente...</option>
                  <option value="licenca_uso">Licença de uso após quitação</option>
                  <option value="cessao_apos_pagamento">Cessão dos entregáveis finais após quitação</option>
                  <option value="personalizado">Personalizado</option>
                </select>
              </FormField>

            {portfolioChoice === "personalizado" ? (
              <FormField label="Texto personalizado de portfólio" required error={errors.texto_personalizado_uso_portfolio?.message} className="md:col-span-2">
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
                    {(!contrato?.id || contrato?.status_contrato === "proposta") ? (
                      <div className="rounded-xl border border-border bg-background/50 px-4 py-2.5 text-sm text-foreground">
                        Proposta
                        <input type="hidden" value="proposta" {...register("status_contrato")} />
                        <p className="mt-1 text-[11px] text-muted-foreground">Use “Ativar contrato” na lista para gerar Financeiro + Operação + Drive.</p>
                      </div>
                    ) : (
                      <select id="status_contrato" {...register("status_contrato")} className={formControlClassName}>
                        {["ativo", "pausado"].map((status) => (<option key={status} value={status}>{status}</option>))}
                      </select>
                    )}
                  </FormField>
                  <FormField label="SLA de aprovação" error={errors.sla_aprovacao?.message}>
                    <input id="sla_aprovacao" {...register("sla_aprovacao")} className={formControlClassName}/>
                  </FormField>
                </div>

                <DriveFolderLink
                  url={selectedDriveUrl}
                  label="Pasta raiz do cliente"
                  description="Link derivado automaticamente do cadastro do cliente."
                  loading={ensureDriveStructure.isPending}
                  onCreate={selectedClient?.id && !selectedDriveUrl ? handleEnsureDrive : undefined}
                  createLabel="Criar estrutura do Drive"
                  emptyMessage={selectedClient ? "O cliente ainda não possui estrutura no Drive." : "Selecione um cliente para resolver a pasta."}
                />

                <FormField label="Observações internas" error={errors.observacoes?.message}>
                  <textarea id="observacoes" readOnly={nativeNote} rows={3} {...register("observacoes")} className={`${formControlClassName} resize-none`}/>
                </FormField>

                <FormField label="Texto legado" error={errors.contrato_texto_personalizado?.message}>
                  <textarea id="contrato_texto_personalizado" rows={3} {...register("contrato_texto_personalizado")} placeholder="Mantido apenas para compatibilidade com contratos antigos." className={`${formControlClassName} resize-none`} />
                  <p className="mt-1 text-xs text-amber-400">Não é usado como cláusula no PDF determinístico.</p>
                </FormField>
              </div>
            </details>
          </div>
          </fieldset>

          {contrato?.id ? (
            <ContractDocumentPanel
              contractId={contrato.id}
              closed={isClosed || contrato?.arquivado === true}
              hasUnsavedChanges={canSave && isDirty}
              beforeDocumentAction={saveBeforeDocumentAction}
            />
          ) : (
            <p className="rounded-xl border border-border bg-secondary p-3 text-xs text-muted-foreground">Salve o contrato antes de gerar a prévia ou emitir uma versão.</p>
          )}

          </div>

          <div className="shrink-0 border-t border-border bg-card pt-3">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
              {contrato?.id && canSave ? (
                <p className={`text-[11px] font-medium ${saveContrato.isPending ? "text-next-cyan" : isDirty ? "text-amber-300" : "text-emerald-300"}`}>
                  {saveContrato.isPending ? "Salvando..." : isDirty ? "Alterações pendentes" : "Salvo"}
                </p>
              ) : null}
              {contrato?.id && canDelete && deleteEligibility.loading ? (
                <p className="text-xs text-muted-foreground">Verificando preservação histórica...</p>
              ) : null}
              {contrato?.id && canDelete && !deleteEligibility.loading && deleteEligibility.blockers?.length > 0 ? (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                  <p className="font-semibold">Contrato preservado por histórico</p>
                  <p className="mt-1 text-amber-100/80">{deleteEligibility.reason}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {deleteEligibility.blockers.map((blocker) => (
                      <span key={blocker.key} className="rounded-full border border-amber-500/20 bg-background/30 px-2 py-1 text-[11px]">
                        {blocker.label}: {blocker.count}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
              {contrato?.id && canDelete && !deleteEligibility.loading && deleteEligibility.eligible ? (
                <button type="button" onClick={() => setDeleteDialogOpen(true)} className="text-sm font-semibold text-red-400 transition-colors hover:text-red-300" disabled={isBusy}>
                  Excluir permanentemente
                </button>
              ) : null}
              </div>

              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="rounded-xl border border-border bg-secondary px-3.5 py-2.5 text-sm text-foreground/60"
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
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir contrato permanentemente?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Essa ação só é permitida para contratos encerrados sem histórico financeiro, ciclos, projetos ou documentos emitidos. Se houver histórico obrigatório, o Next OS bloqueará a exclusão e manterá o contrato preservado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-secondary text-foreground hover:bg-secondary/80">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 text-white hover:bg-red-500/90">
              {deleteContrato.isPending ? "Excluindo..." : "Excluir permanentemente"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>);
}
