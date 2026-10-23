import { useEffect, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { catalogoFormSchema, getCatalogoDefaultValues, toCatalogPayload } from "@/features/os/catalogo/catalogo.schema";
import { DELIVERABLE_CONTROL_OPTIONS, DELIVERABLE_TYPES, PRICE_TYPES, PRODUCT_CATEGORIES, PROJECT_COMPONENT_OPTIONS, SERVICE_OPTIONS } from "@/features/os/catalogo/catalogo.options";
import { useArchiveCatalogoMutation, useRestoreCatalogoMutation, useSaveCatalogoMutation } from "@/hooks/next-os/useNextOS";

export function CatalogoModal({ open, onOpenChange, item, canManageSite = false }) {
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const saveCatalogo = useSaveCatalogoMutation();
  const archiveCatalogo = useArchiveCatalogoMutation();
  const restoreCatalogo = useRestoreCatalogoMutation();
  const { register, handleSubmit, reset, control, setValue, watch, formState: { errors } } = useForm({
    resolver: /** @type {any} */ (zodResolver(catalogoFormSchema)),
    defaultValues: /** @type {any} */ (getCatalogoDefaultValues(item)),
  });
  const { fields, append, remove } = useFieldArray({ control, name: "entregaveis" });
  const precoTipo = watch("preco_tipo");
  const categoria = watch("categoria_produto");

  useEffect(() => {
    reset(getCatalogoDefaultValues(item));
  }, [item?.id, reset]); // eslint-disable-line react-hooks/exhaustive-deps

  const isEditing = Boolean(item?.id);
  const isBusy = saveCatalogo.isPending || archiveCatalogo.isPending || restoreCatalogo.isPending;
  const onSubmit = handleSubmit((values) => {
    const { id: _id, ...cleanValues } = values;
    const payload = toCatalogPayload(cleanValues);
    if (!canManageSite) {
      delete payload.ordem_exibicao_site;
      delete payload.imagem_capa_site;
      delete payload.visivel_no_site;
      delete payload.destaque_site;
    }
    const saving = saveCatalogo.mutateAsync({ id: item?.id, data: payload });
    onOpenChange(false);
    void saving
      .then(() => { if (!isEditing) reset(getCatalogoDefaultValues(undefined)); })
      .catch(() => onOpenChange(true));
  });

  const handleArchive = async () => {
    if (!item?.id) return;
    const motivo = window.prompt("Motivo do arquivamento (opcional):", item.motivo_arquivamento || "");
    if (motivo === null) return;
    setArchiveDialogOpen(false);
    onOpenChange(false);
    void archiveCatalogo.mutateAsync({ id: item.id, motivo }).catch(() => onOpenChange(true));
  };

  const handleRestore = () => {
    if (!item?.id) return;
    onOpenChange(false);
    void restoreCatalogo.mutateAsync(item.id).catch(() => onOpenChange(true));
  };

  return (<>
    <BaseModal open={open} onOpenChange={onOpenChange} title={item?.id ? "Editar produto" : "Novo produto"} description="Defina o que é vendido, os serviços incluídos e o que vira Entregável na produção." className="max-w-4xl">
      <form onSubmit={onSubmit} className="os-modal-form space-y-7" noValidate>
        <section className="space-y-3">
          <div><h3 className="font-bold text-foreground">Produto</h3><p className="text-xs text-muted-foreground">Informações comerciais essenciais. Slug, linha e resumo de entrega são gerados automaticamente.</p></div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField label="Nome do produto" required error={errors.nome_produto?.message}><input {...register("nome_produto")} placeholder="Ex.: Plano Authority" className={formControlClassName}/></FormField>
            <FormField label="Categoria" required error={errors.categoria_produto?.message}><select {...register("categoria_produto")} className={formControlClassName}>{PRODUCT_CATEGORIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></FormField>
            <FormField label="Preço (R$)" required error={errors.preco?.message}><input type="number" step="0.01" disabled={precoTipo === "sob_consulta"} {...register("preco")} className={formControlClassName}/></FormField>
            <FormField label="Custo interno (R$)" error={errors.custo_interno?.message}><input type="number" min="0" step="0.01" {...register("custo_interno")} className={formControlClassName}/><p className="mt-1 text-xs text-muted-foreground">Valor interno fixo usado no controle de custos. Não aparece no site.</p></FormField>
            <FormField label="Como exibir o preço" required error={errors.preco_tipo?.message}><select {...register("preco_tipo")} className={formControlClassName}>{PRICE_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></FormField>
            <FormField label="Ideal para" error={errors.ideal_para?.message} className="md:col-span-2"><input {...register("ideal_para")} placeholder="Ex.: Gerar autoridade" className={formControlClassName}/></FormField>
            <FormField label="Descrição comercial" error={errors.resumo_comercial?.message} className="md:col-span-2"><textarea rows={2} {...register("resumo_comercial")} placeholder="Uma frase curta para explicar a proposta do produto." className={`${formControlClassName} resize-none`}/></FormField>
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-border bg-secondary/30 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="font-bold text-foreground">Entregáveis</h3><p className="text-xs text-muted-foreground">Somente estes itens serão criados automaticamente no board quando a tarefa de Edição iniciar. Em lote cria um card para controlar toda a quantidade; Individual cria um card por unidade.</p></div>
            <button type="button" onClick={() => append({ tipo: "reels", nome: "Reel", quantidade: 1, duracao_max_segundos: 0, controle: "lote" })} className="inline-flex items-center gap-2 rounded-xl border border-next-pink/30 bg-next-pink/10 px-3 py-2 text-xs font-semibold text-next-pink"><Plus className="h-4 w-4"/> Adicionar entregável</button>
          </div>
          {fields.length === 0 ? <div className="rounded-xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">Nenhum entregável configurado. Isso é válido para projetos cujo escopo será definido depois.</div> : null}
          <div className="space-y-3">
            {fields.map((field, index) => (
              <div key={field.id} className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-card p-3 md:grid-cols-[1.1fr_1.2fr_.65fr_.75fr_.8fr_auto] md:items-end">
                <FormField label="Tipo" error={errors.entregaveis?.[index]?.tipo?.message}><select {...register(`entregaveis.${index}.tipo`)} onChange={(event) => { const next = event.target.value; setValue(`entregaveis.${index}.tipo`, next); const option = DELIVERABLE_TYPES.find((item) => item.value === next); if (option) setValue(`entregaveis.${index}.nome`, option.defaultName); }} className={formControlClassName}>{DELIVERABLE_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></FormField>
                <FormField label="Nome" error={errors.entregaveis?.[index]?.nome?.message}><input {...register(`entregaveis.${index}.nome`)} className={formControlClassName}/></FormField>
                <FormField label="Qtd." error={errors.entregaveis?.[index]?.quantidade?.message}><input type="number" min="1" {...register(`entregaveis.${index}.quantidade`)} className={formControlClassName}/></FormField>
                <FormField label="Até (seg.)" error={errors.entregaveis?.[index]?.duracao_max_segundos?.message}><input type="number" min="0" placeholder="—" {...register(`entregaveis.${index}.duracao_max_segundos`)} className={formControlClassName}/></FormField>
                <FormField label="Controle" error={errors.entregaveis?.[index]?.controle?.message}><select {...register(`entregaveis.${index}.controle`)} className={formControlClassName}>{DELIVERABLE_CONTROL_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></FormField>
                <button type="button" onClick={() => remove(index)} title="Remover entregável" className="mb-1 rounded-xl border border-red-500/20 p-2.5 text-red-400 hover:bg-red-500/10"><Trash2 className="h-4 w-4"/></button>
              </div>
            ))}
          </div>
        </section>

        {["projeto", "avulso"].includes(categoria) ? (
          <section className="space-y-3 rounded-2xl border border-next-pink/20 bg-next-pink/[0.035] p-4">
            <div>
              <h3 className="font-bold text-foreground">Etapas operacionais do projeto</h3>
              <p className="text-xs text-muted-foreground">Uma etapa por linha. Estas tarefas aparecem como prévia quando alguém clicar em “Gerar estrutura do projeto”. Se deixar vazio, o Next OS sugere uma estrutura conforme o tipo do serviço.</p>
            </div>
            <FormField label="Tarefas padrão" error={errors.tarefas_padrao?.message}>
              <textarea
                rows={6}
                {...register("tarefas_padrao")}
                placeholder={"Coletar briefing|onboarding\nMapear requisitos|planejamento\nDesenvolver solução|producao\nTestar e revisar|revisao\nTreinar cliente|aprovacao\nEntregar projeto|publicacao"}
                className={`${formControlClassName} resize-y`}
              />
              <p className="mt-1 text-[11px] text-muted-foreground">Opcional: depois do título, use <strong>|tipo</strong>. Tipos aceitos incluem onboarding, planejamento, roteiro, gravação, edição, produção, revisão, aprovação e publicação.</p>
            </FormField>
          </section>
        ) : null}

        {categoria === "projeto" ? (
          <section className="space-y-3 rounded-2xl border border-next-cyan/20 bg-next-cyan/[0.04] p-4">
            <div><h3 className="font-bold text-foreground">Componentes do projeto</h3><p className="text-xs text-muted-foreground">Flags estruturais para identificar rapidamente o que existe no projeto. Não criam entregáveis no board.</p></div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {PROJECT_COMPONENT_OPTIONS.map((option) => <label key={option.value} className="flex cursor-pointer items-start gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2.5 text-sm text-foreground/70 hover:border-next-cyan/30"><input type="checkbox" value={option.value} {...register("recursos_projeto")} className="mt-0.5 h-4 w-4 accent-cyan-400"/><span>{option.label}</span></label>)}
            </div>
          </section>
        ) : null}

        <section className="space-y-3">
          <div><h3 className="font-bold text-foreground">Serviços incluídos</h3><p className="text-xs text-muted-foreground">Selecione o que faz parte do escopo. Serviços não criam entregáveis no board.</p></div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SERVICE_OPTIONS.map((option) => <label key={option.value} className="flex cursor-pointer items-start gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2.5 text-sm text-foreground/70 hover:border-next-pink/30"><input type="checkbox" value={option.value} {...register("servicos_incluidos")} className="mt-0.5 h-4 w-4 accent-pink-500"/><span>{option.label}</span></label>)}
          </div>
        </section>

        <details className="rounded-2xl border border-border bg-secondary/20 p-4">
          <summary className="cursor-pointer font-semibold text-foreground">Condições e publicação</summary>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {categoria === "recorrente" ? <FormField label="Permanência mínima (meses)" error={errors.minimo_meses?.message}><input type="number" min="0" {...register("minimo_meses")} className={formControlClassName}/></FormField> : null}
            <FormField label="Ajustes" error={errors.ajustes?.message}><input {...register("ajustes")} placeholder="Ex.: 1 rodada" className={formControlClassName}/></FormField>
            <FormField label="Prazo de aprovação" error={errors.aprovacao?.message}><input {...register("aprovacao")} placeholder="Ex.: 24h/48h" className={formControlClassName}/></FormField>
            {canManageSite ? <FormField label="Ordem no site" error={errors.ordem_exibicao_site?.message}><input type="number" min="0" {...register("ordem_exibicao_site")} className={formControlClassName}/></FormField> : null}
            <FormField label="Não inclui" error={errors.nao_inclui?.message} className="md:col-span-2"><textarea rows={2} {...register("nao_inclui")} placeholder="Ex.: verba de mídia; deslocamentos extraordinários" className={`${formControlClassName} resize-none`}/></FormField>
            {canManageSite ? <FormField label="Imagem de capa (URL)" error={errors.imagem_capa_site?.message} className="md:col-span-2"><input {...register("imagem_capa_site")} className={formControlClassName}/></FormField> : null}
          </div>
          <div className="mt-4 flex flex-wrap gap-4">
            {canManageSite ? <label className="flex items-center gap-2 text-sm text-foreground/70"><input type="checkbox" {...register("visivel_no_site")} className="h-4 w-4 accent-pink-500"/> Visível no site</label> : null}
            {canManageSite ? <label className="flex items-center gap-2 text-sm text-foreground/70"><input type="checkbox" {...register("destaque_site")} className="h-4 w-4 accent-pink-500"/> Destaque no site</label> : null}
            <FormField label="Status" error={errors.status?.message}><select {...register("status")} className={formControlClassName}>{["ativo", "inativo", "interno", "rascunho"].map((status) => <option key={status} value={status}>{status}</option>)}</select></FormField>
          </div>
        </details>

        <div className="os-modal-footer flex flex-wrap items-center justify-between gap-3">
          <div>{item?.id ? (item.arquivado === true ? <button type="button" onClick={handleRestore} className="text-sm text-next-cyan" disabled={isBusy}>Restaurar produto</button> : <button type="button" onClick={() => setArchiveDialogOpen(true)} className="text-sm text-amber-400" disabled={isBusy}>Arquivar produto</button>) : null}</div>
          <div className="flex gap-3"><button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60" disabled={isBusy}>Cancelar</button><button type="submit" disabled={isBusy} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saveCatalogo.isPending ? "Salvando..." : "Salvar"}</button></div>
        </div>
      </form>
    </BaseModal>

    <AlertDialog open={archiveDialogOpen} onOpenChange={setArchiveDialogOpen}><AlertDialogContent className="border-border bg-card text-foreground dark:text-white"><AlertDialogHeader><AlertDialogTitle>Arquivar produto?</AlertDialogTitle><AlertDialogDescription className="text-muted-foreground dark:text-white/40">O produto sairá das listagens ativas e poderá ser restaurado. Contratos e ciclos antigos permanecem preservados.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel className="border-border bg-secondary text-foreground dark:text-white">Cancelar</AlertDialogCancel><AlertDialogAction onClick={handleArchive} className="bg-amber-700 text-white dark:bg-amber-500">{archiveCatalogo.isPending ? "Arquivando..." : "Arquivar"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </>);
}
