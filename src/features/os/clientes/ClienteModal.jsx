import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from "@/components/ui/alert-dialog";
import { clienteFormSchema, getClienteDefaultValues } from "@/features/os/clientes/cliente.schema";
import { useDeleteClienteMutation, useEnsureDriveStructureMutation, useSaveClienteMutation } from "@/hooks/next-os/useNextOS";
import { BRAZIL_STATES, CLIENT_ORIGIN_OPTIONS } from "@/lib/next-os-constants";
import { useAuth } from "@/lib/AuthContext";
import { appParams } from "@/lib/app-params";
import { ClienteDuplicateMarker } from './ClienteDuplicateMarker';
import { ClientSocialChannelsPanel } from "@/features/os/clientes/ClientSocialChannelsPanel";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

import { getOperationalAccessScope } from "@/services/access/operational-cache";

export function ClienteModal({ open, onOpenChange, cliente, onClienteUpdated }) {
    const { canPerform, empresaId, nativeCapabilities, user } = useAuth();
    const nativeSaveIntent = useRef(null);
    const nativeFormSnapshot = useRef(null);
    const [nativeVersionError, setNativeVersionError] = useState("");
    const nativeSaveInFlight = useRef(false);
    const canSave = canPerform(cliente?.id ? "update" : "create", "Cliente");
    const canArchive = canPerform("archive", "Cliente");
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [archivePending, setArchivePending] = useState(false);
    const [archiveError, setArchiveError] = useState("");
    const archiveIntent = useRef(null);
    const archiveInFlight = useRef(false);
    const [driveError, setDriveError] = useState("");
    const [driveState, setDriveState] = useState(() => ({
        driveFolderId: cliente?.driveFolderId || "",
        driveFolderUrl: cliente?.driveFolderUrl || "",
        driveAtivosFixosFolderId: cliente?.driveAtivosFixosFolderId || "",
        driveStructureVersion: Number(cliente?.driveStructureVersion || 0),
        driveStructureStatus: cliente?.driveStructureStatus || "",
    }));
    const [cepLoading, setCepLoading] = useState(false);
    const [cepError, setCepError] = useState("");
    const [portalPin, setPortalPin] = useState("");
    const [portalPinSaving, setPortalPinSaving] = useState(false);
    const [portalPinMessage, setPortalPinMessage] = useState("");
    const lastFetchedCep = useRef("");

    const saveCliente = useSaveClienteMutation();
    const deleteCliente = useDeleteClienteMutation();
    const ensureDriveStructure = useEnsureDriveStructureMutation();

    // useForm deve vir antes de qualquer uso de watch/setValue/etc.
    const { register, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm({
        resolver: zodResolver(clienteFormSchema),
        defaultValues: getClienteDefaultValues(cliente),
    });

    const cepValue = watch("cep");
    const tipoPessoa = watch("tipo_pessoa");
    const status = watch("status");
    const isLead = status === "lead";

    // Busca automática ao completar 8 dígitos numéricos
    useEffect(() => {
        const raw = (cepValue || "").replace(/\D/g, "");
        if (raw.length !== 8) return;
        if (raw === lastFetchedCep.current) return;
        const timer = setTimeout(async () => {
            lastFetchedCep.current = raw;
            setCepLoading(true);
            setCepError("");
            try {
                const res = await fetch(`https://viacep.com.br/ws/${raw}/json/`);
                const data = await res.json();
                if (data.erro) {
                    setCepError("CEP não encontrado.");
                    return;
                }
                setValue("cep", `${raw.slice(0, 5)}-${raw.slice(5)}`, { shouldDirty: true });
                if (data.logradouro) setValue("rua", data.logradouro, { shouldDirty: true });
                if (data.bairro) setValue("bairro", data.bairro, { shouldDirty: true });
                if (data.localidade) setValue("cidade", data.localidade, { shouldDirty: true });
                if (data.uf) setValue("estado", data.uf, { shouldDirty: true });
            } catch (_) {
                setCepError("Não foi possível carregar o endereço.");
            } finally {
                setCepLoading(false);
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [cepValue, setValue]);

    // Só re-hidrata quando a identidade do cliente muda (id diferente)
    useEffect(() => {
        lastFetchedCep.current = "";
        setCepError("");
        setDriveError("");
        setPortalPin("");
        setPortalPinMessage("");
        setDriveState({
            driveFolderId: cliente?.driveFolderId || "",
            driveFolderUrl: cliente?.driveFolderUrl || "",
            driveAtivosFixosFolderId: cliente?.driveAtivosFixosFolderId || "",
            driveStructureVersion: Number(cliente?.driveStructureVersion || 0),
            driveStructureStatus: cliente?.driveStructureStatus || "",
        });
        nativeFormSnapshot.current = cliente?.id ? { id: cliente.id, userId: user?.id, empresaId, revision: cliente.native_revision } : null;
        setNativeVersionError("");
        reset(getClienteDefaultValues(cliente));
    }, [cliente?.id, reset]); // eslint-disable-line react-hooks/exhaustive-deps

    const statusOptions = useMemo(() => ["lead", "ativo", "pausado", "encerrado"], []);

    const onSubmit = handleSubmit((values) => {
        const { id: _id, ...data } = values;
        const id = cliente?.id;
        if (appParams.nativeSession !== true) {
            const saving = saveCliente.mutateAsync({ id, data });
            onOpenChange(false);
            void saving.catch(() => onOpenChange(true));
            return;
        }
        if (nativeSaveInFlight.current || !user?.id || !empresaId || !canSave) return;
        const snapshot = nativeFormSnapshot.current;
        const expectedRevision = id ? snapshot?.revision : undefined;
        if (id && (snapshot?.id !== id || snapshot.userId !== user.id || snapshot.empresaId !== empresaId ||
            typeof expectedRevision !== "string" || !/^[1-9][0-9]{0,18}$/.test(expectedRevision))) {
            setNativeVersionError("Atualize a página e reabra este cliente para carregar sua versão antes de editar.");
            return;
        }
        setNativeVersionError("");
        const scope = JSON.stringify([user.id, empresaId, id ?? "", expectedRevision ?? "", data]);
        const existing = nativeSaveIntent.current;
        const commandId = existing?.scope === scope ? existing.commandId : globalThis.crypto.randomUUID();
        nativeSaveIntent.current = { scope, commandId };
        nativeSaveInFlight.current = true;
        return saveCliente.mutateAsync({ id, data, commandId, ...(id ? { expectedRevision } : {}) }).then(() => {
            nativeSaveIntent.current = null;
            onOpenChange(false);
        }).catch((error) => {
            if (["CRM_VERSION_CONFLICT", "CRM_VERSION_REQUIRED"].includes(error?.code)) {
                setNativeVersionError("Este cliente foi alterado em outra tela. Reabra o cadastro antes de salvar novamente.");
            }
            // Keep form values and the request id for retries of the same intent.
        }).finally(() => { nativeSaveInFlight.current = false; });
    });

    const startArchive = () => {
        const id = cliente?.id;
        if (!id || !canArchive || archiveInFlight.current) return;
        const accessScope = getOperationalAccessScope();
        const native = appParams.nativeSession === true;
        if (native && (!user?.id || !empresaId || !accessScope || cliente.empresa_id !== empresaId)) return;
        const previous = archiveIntent.current;
        if (previous?.id !== id || previous?.accessScope !== accessScope || previous?.empresaId !== empresaId ||
            previous?.userId !== user?.id || previous?.native !== native) {
            archiveIntent.current = { id, accessScope, empresaId, userId: user?.id, native,
                commandId: native ? "crm-archive:" + globalThis.crypto.randomUUID() : undefined };
        }
        setArchiveError("");
        setDeleteDialogOpen(true);
    };

    const handleDelete = async (event) => {
        // Radix fecha a confirmação por padrão. Apenas o recebimento do comprovante pode fechá-la.
        event.preventDefault();
        const intent = archiveIntent.current;
        if (!intent || archiveInFlight.current || !canArchive) return;
        if (intent.id !== cliente?.id || intent.userId !== user?.id || intent.empresaId !== empresaId ||
            intent.accessScope !== getOperationalAccessScope() || intent.native !== (appParams.nativeSession === true)) {
            setArchiveError("O acesso mudou. Reabra o cadastro antes de arquivar.");
            return;
        }
        archiveInFlight.current = true;
        setArchivePending(true);
        setArchiveError("");
        try {
            await deleteCliente.mutateAsync(intent.native ? { id: intent.id, nativeIntent: {
                empresaId: intent.empresaId, accessScope: intent.accessScope, commandId: intent.commandId,
            } } : { id: intent.id });
            archiveIntent.current = null;
            setDeleteDialogOpen(false);
            if (intent.accessScope === getOperationalAccessScope()) onOpenChange(false);
        } catch (error) {
            // Resposta perdida e demais falhas mantêm o mesmo commandId para reconciliação.
            setArchiveError(error instanceof Error ? error.message : "Não foi possível confirmar o arquivamento.");
        } finally {
            archiveInFlight.current = false;
            setArchivePending(false);
        }
    };

    const isBusy = saveCliente.isPending || archivePending || portalPinSaving;

    const handleSetPortalPin = async () => {
        if (!cliente?.id) return;
        const pin = String(portalPin || "").replace(/\D/g, "").slice(0, 4);
        if (!/^\d{4}$/.test(pin)) {
            setPortalPinMessage("Digite exatamente 4 números.");
            return;
        }
        setPortalPinSaving(true);
        setPortalPinMessage("");
        try {
            await invokeNextOSBackendFunction("cycleShare", {
                operation: "set_client_pin", clientId: cliente.id, pin,
            });
            setPortalPin("");
            setPortalPinMessage("PIN do Portal atualizado. A senha anterior deixou de funcionar.");
        } catch (error) {
            setPortalPinMessage(error?.message || "Não foi possível atualizar o PIN agora.");
        } finally {
            setPortalPinSaving(false);
        }
    };

    const handleCreateDriveFolder = async () => {
        if (!cliente?.id) return;
        setDriveError("");
        try {
            const result = await ensureDriveStructure.mutateAsync({ clienteId: cliente.id });
            const updated = { ...driveState, ...(result?.cliente || {}) };
            setDriveState(updated);
            onClienteUpdated?.(updated);
        } catch (err) {
            setDriveError(err.message || "Erro ao criar pasta no Drive.");
        }
    };

    return (<>
      <BaseModal open={open} onOpenChange={next => { if (!archiveInFlight.current) onOpenChange(next); }} title={cliente?.id ? "Editar cliente" : "Novo cliente"} description="Leads e clientes do Next OS" className="max-w-3xl">
        <form onSubmit={onSubmit} className="os-modal-form space-y-6" noValidate>
          <div className="space-y-4">
            <input type="hidden" {...register("status")} />

            <div className="rounded-2xl border border-border bg-secondary/40 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-foreground">{isLead ? "Lead" : "Cliente"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{isLead ? "Cadastre só o essencial agora. Os dados jurídicos entram quando houver contratação." : "Ficha completa para contrato e operação."}</p>
                </div>
                {isLead ? (
                  <button type="button" onClick={() => setValue("status", "ativo", { shouldDirty: true, shouldValidate: true })} className="rounded-xl bg-next-cyan px-4 py-2.5 text-sm font-semibold text-black">
                    Ativar cliente
                  </button>
                ) : (
                  <select value={status || "ativo"} onChange={(event) => setValue("status", /** @type {"ativo" | "lead" | "encerrado" | "pausado"} */ (event.target.value), { shouldDirty: true, shouldValidate: true })} className={formControlClassName + " sm:max-w-44"}>
                    {statusOptions.filter((item) => item !== "lead").map((item) => (<option key={item} value={item}>{item}</option>))}
                  </select>
                )}
              </div>
            </div>

            <FormField label={isLead ? "Nome do lead" : (tipoPessoa === "pj" ? "Nome completo do contato (pessoa física)" : "Nome completo")} required error={errors.nome?.message}>
              <input {...register("nome")} className={formControlClassName}/>
            </FormField>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <FormField label="Telefone / WhatsApp" error={errors.telefone_whatsapp?.message}>
                <input {...register("telefone_whatsapp")} className={formControlClassName}/>
              </FormField>
              <FormField label="E-mail" error={errors.email?.message}>
                <input type="email" {...register("email")} className={formControlClassName}/>
              </FormField>
              <FormField label="Origem" error={errors.origem?.message}>
                <select {...register("origem")} className={formControlClassName}>
                  {CLIENT_ORIGIN_OPTIONS.map((item) => (<option key={item.value} value={item.value}>{item.label}</option>))}
                </select>
              </FormField>
              <FormField label="Origem detalhada" error={errors.origem_detalhada?.message}>
                <input {...register("origem_detalhada")} className={formControlClassName}/>
              </FormField>
            </div>

            {!isLead ? (<>
              <div className="rounded-2xl border border-next-cyan/20 bg-next-cyan/[0.04] p-4">
                <p className="text-sm font-bold text-foreground">Dados para contratação</p>
                <p className="mt-1 text-xs text-muted-foreground">Obrigatórios para manter o cliente ativo e gerar contratos corretamente.</p>

                <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
                  <FormField label="Pessoa" required error={errors.tipo_pessoa?.message}>
                    <select {...register("tipo_pessoa")} className={formControlClassName}>
                      <option value="pf">Pessoa Física</option>
                      <option value="pj">Pessoa Jurídica</option>
                    </select>
                  </FormField>
                  {tipoPessoa === "pf" ? (<>
                    <FormField label="CPF" required error={errors.cpf?.message}>
                      <input {...register("cpf")} className={formControlClassName}/>
                    </FormField>
                    <FormField label="Nome fantasia / empresa (opcional)" error={errors.nome_fantasia?.message} className="lg:col-span-2">
                      <input {...register("nome_fantasia")} placeholder="Ex.: Top Fit Academia" className={formControlClassName}/>
                    </FormField>
                  </>) : (<>
                    <FormField label="Razão social" required error={errors.razao_social?.message}>
                      <input {...register("razao_social")} className={formControlClassName}/>
                    </FormField>
                    <FormField label="Nome fantasia" required error={errors.nome_fantasia?.message}>
                      <input {...register("nome_fantasia")} className={formControlClassName}/>
                    </FormField>
                    <FormField label="CNPJ" required error={errors.cnpj?.message}>
                      <input {...register("cnpj")} className={formControlClassName}/>
                    </FormField>
                    <FormField label="Nome completo do representante / responsável pelo CNPJ" error={errors.representante_legal_nome?.message} className="lg:col-span-2">
                      <input {...register("representante_legal_nome")} placeholder="Nome e sobrenomes da pessoa física" autoComplete="name" className={formControlClassName}/>
                      <p className="mt-1 text-xs text-muted-foreground">Usado na saudação do WhatsApp e na sugestão de nome para o aceite eletrônico. Se não informado, será usado o contato pessoa física, quando identificado.</p>
                    </FormField>
                  </>)}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-secondary/50 p-4">
                <p className="mb-3 text-sm font-semibold text-foreground">Endereço do contrato</p>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
                  <FormField label={`CEP${cepLoading ? " (buscando...)" : ""}`} required error={cepError || errors.cep?.message} className="lg:col-span-1">
                    <input {...register("cep")} placeholder="00000-000" className={formControlClassName}/>
                  </FormField>
                  <FormField label="Rua" required error={errors.rua?.message} className="lg:col-span-3">
                    <input {...register("rua")} className={formControlClassName}/>
                  </FormField>
                  <FormField label="Número" required error={errors.numero?.message}>
                    <input {...register("numero")} className={formControlClassName}/>
                  </FormField>
                  <FormField label="Complemento" error={errors.complemento?.message} className="lg:col-span-2">
                    <input {...register("complemento")} className={formControlClassName}/>
                  </FormField>
                  <FormField label="Bairro" error={errors.bairro?.message}>
                    <input {...register("bairro")} className={formControlClassName}/>
                  </FormField>
                  <FormField label="Cidade" required error={errors.cidade?.message} className="lg:col-span-2">
                    <input {...register("cidade")} className={formControlClassName}/>
                  </FormField>
                  <FormField label="Estado" required error={errors.estado?.message}>
                    <select {...register("estado")} className={formControlClassName}>
                      <option value="">Selecionar...</option>
                      {BRAZIL_STATES.map((state) => (<option key={state.value} value={state.value}>{state.value} • {state.label}</option>))}
                    </select>
                  </FormField>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <FormField label="Instagram" error={errors.instagram?.message}>
                  <input {...register("instagram")} className={formControlClassName}/>
                </FormField>
                <FormField label="Site" error={errors.site?.message}>
                  <input {...register("site")} className={formControlClassName}/>
                </FormField>
                <FormField label="Faturamento mensal" error={errors.faturamento_mensal?.message}>
                  <select {...register("faturamento_mensal")} className={formControlClassName}>
                    <option value="">Selecionar...</option>
                    {["Até R$10.000","Entre R$10.000 a R$50.000","Entre R$50.000 a R$100.000","Entre R$100.000 a R$500.000","Acima de R$500.000"].map((item) => (<option key={item} value={item}>{item}</option>))}
                  </select>
                </FormField>
                <FormField label="Investe em marketing" error={errors.investe_em_marketing?.message}>
                  <select {...register("investe_em_marketing")} className={formControlClassName}>
                    <option value="">Selecionar...</option>
                    {["Ainda não","Sim, de R$500 a R$2.000 / mês","Sim, de R$2.000 a R$5.000 / mês","Sim, de R$5.000 a R$10.000 / mês","Sim, acima de R$10.000 / mês"].map((item) => (<option key={item} value={item}>{item}</option>))}
                  </select>
                </FormField>
              </div>
            </>) : null}

            {cliente?.id && !isLead ? <ClientSocialChannelsPanel clientId={cliente.id} /> : null}

            {cliente?.id && !isLead ? (
              <div className="rounded-2xl border border-border bg-secondary/50 p-4">
                <p className="text-sm font-semibold text-foreground">PIN do Portal do Cliente</p>
                <p className="mt-1 text-xs text-muted-foreground">Senha de 4 números, única para este cliente e válida em todos os ciclos. Por segurança, o PIN atual não é exibido.</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input value={portalPin} onChange={(event) => setPortalPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="new-password" pattern="[0-9]*" maxLength={4} placeholder="0000" aria-label="Novo PIN do Portal do Cliente" className={formControlClassName + " sm:max-w-36"} />
                  <button type="button" disabled={!canSave || portalPinSaving || portalPin.length !== 4} onClick={() => void handleSetPortalPin()} className="min-h-11 rounded-xl bg-next-purple px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                    {portalPinSaving ? "Salvando..." : "Definir novo PIN"}
                  </button>
                </div>
                {portalPinMessage ? <p className="mt-2 text-xs text-muted-foreground">{portalPinMessage}</p> : null}
              </div>
            ) : null}

            {cliente?.id && !isLead ? (
              <div className="space-y-2">
                <DriveFolderLink
                  url={driveState.driveFolderUrl || (driveState.driveFolderId ? `https://drive.google.com/drive/folders/${driveState.driveFolderId}` : "")}
                  label="Pasta do cliente no Google Drive"
                  description={driveState.driveStructureVersion >= 2
                    ? "Estrutura do Drive atualizada (v2)."
                    : driveState.driveFolderId
                      ? "Estrutura antiga detectada. As pastas legadas serão preservadas."
                      : "A raiz e 01_ATIVOS_FIXOS serão criadas sem remover arquivos existentes."}
                  loading={ensureDriveStructure.isPending}
                  onCreate={driveState.driveStructureVersion < 2 || driveState.driveStructureStatus === "error" || !driveState.driveFolderId ? handleCreateDriveFolder : undefined}
                  createLabel={driveState.driveFolderId ? "Atualizar estrutura do Drive" : driveError ? "Tentar novamente" : "Criar estrutura do Drive"}
                />
                {driveError ? <p className="text-xs text-red-400">{driveError}</p> : null}
              </div>
            ) : null}

            {open && cliente?.id && empresaId && nativeCapabilities?.crmDuplicateMarker === true ? (
              <ClienteDuplicateMarker key={empresaId + ":" + cliente.id} empresaId={empresaId} clientId={cliente.id} />
            ) : null}
            <FormField label="Observações" error={errors.observacoes?.message}>
              <textarea rows={3} {...register("observacoes")} className={`${formControlClassName} resize-none`}/>
            </FormField>
          </div>

          {nativeVersionError ? <p role="alert" className="px-4 py-2 text-sm text-red-500">{nativeVersionError}</p> : null}
          <div className="os-modal-footer flex flex-wrap items-center justify-between gap-3">
            <div>
              {cliente?.id && canArchive ? (<button type="button" onClick={startArchive} className="text-sm text-red-400 transition-colors hover:text-red-300" disabled={isBusy}>Arquivar cliente</button>) : null}
            </div>
            <div className="flex gap-3">
              <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60" disabled={isBusy}>Cancelar</button>
              {canSave ? <button type="submit" disabled={isBusy} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {saveCliente.isPending ? "Salvando..." : "Salvar"}
              </button> : null}
            </div>
          </div>
        </form>
      </BaseModal>

      <AlertDialog open={open && deleteDialogOpen} onOpenChange={next => { if (!archiveInFlight.current) setDeleteDialogOpen(next); }}>
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar cliente?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">Essa ação removerá o registro do CRM interno.</AlertDialogDescription>
          </AlertDialogHeader>
          {archiveError ? <p role="alert" className="text-sm text-red-400">{archiveError}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archivePending} className="border-border bg-secondary text-foreground hover:bg-secondary/80">Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={archivePending || !canArchive} onClick={handleDelete} className="bg-red-500 text-white hover:bg-red-500/90">
              {archivePending ? "Arquivando..." : "Arquivar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>);
}
