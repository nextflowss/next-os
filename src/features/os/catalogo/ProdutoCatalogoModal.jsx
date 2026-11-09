import { useEffect, useState } from "react";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { useArchiveCatalogoMutation, useRestoreCatalogoMutation, useSaveCatalogoMutation } from "@/hooks/next-os/useNextOS";

function slugify(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function initialForm(item) {
  return {
    nome_produto: item?.nome_produto || "",
    linha: item?.linha || "Impressos",
    especificacao: item?.especificacao || "",
    unidade_venda: item?.unidade_venda || "unidade",
    preco: item?.preco ?? "",
    custo_interno: item?.custo_interno ?? "",
    resumo_comercial: item?.resumo_comercial || "",
    status: item?.status || "ativo",
  };
}

export function ProdutoCatalogoModal({ open, onOpenChange, item }) {
  const [form, setForm] = useState(() => initialForm(item));
  const saveCatalogo = useSaveCatalogoMutation();
  const archiveCatalogo = useArchiveCatalogoMutation();
  const restoreCatalogo = useRestoreCatalogoMutation();
  const busy = saveCatalogo.isPending || archiveCatalogo.isPending || restoreCatalogo.isPending;

  useEffect(() => {
    if (open) setForm(initialForm(item));
  }, [open, item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const handleSave = async (event) => {
    event.preventDefault();
    const name = form.nome_produto.trim();
    if (!name) return;
    const price = Number(form.preco || 0);
    const priceLabel = price > 0 ? `R$ ${price.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}` : "Sob consulta";
    const payload = {
      tipo_item: "produto",
      nome_produto: name,
      slug: item?.slug || slugify(name),
      linha: form.linha.trim() || "Produtos",
      especificacao: form.especificacao.trim(),
      unidade_venda: form.unidade_venda.trim() || "unidade",
      categoria_produto: "avulso",
      tipo_contrato: "one-demand",
      preco: price,
      custo_interno: Number(form.custo_interno || 0),
      preco_tipo: price > 0 ? "fixo" : "sob_consulta",
      preco_publico_resumo: priceLabel,
      faixa_preco_publica: priceLabel,
      resumo_comercial: form.resumo_comercial.trim(),
      servicos_incluidos: [],
      recursos_projeto: [],
      entregaveis: [],
      tarefas_padrao: "",
      visivel_no_site: false,
      destaque_site: false,
      status: form.status,
    };
    onOpenChange(false);
    try {
      await saveCatalogo.mutateAsync({ id: item?.id, data: payload });
    } catch {
      onOpenChange(true);
    }
  };

  const handleArchive = async () => {
    if (!item?.id) return;
    onOpenChange(false);
    try {
      await archiveCatalogo.mutateAsync({ id: item.id, motivo: "Produto arquivado no catálogo." });
    } catch {
      onOpenChange(true);
    }
  };

  const handleRestore = async () => {
    if (!item?.id) return;
    onOpenChange(false);
    try {
      await restoreCatalogo.mutateAsync(item.id);
    } catch {
      onOpenChange(true);
    }
  };

  return (
    <BaseModal
      open={open}
      onOpenChange={onOpenChange}
      title={item?.id ? "Editar produto" : "Novo produto"}
      description="Cadastro simples para itens vendidos pela empresa."
      className="max-w-2xl"
    >
      <form onSubmit={handleSave} className="space-y-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <FormField label="Produto" required className="md:col-span-2">
            <input value={form.nome_produto} onChange={(e) => set("nome_produto", e.target.value)} placeholder="Ex.: Milheiro de panfleto" className={formControlClassName} />
          </FormField>
          <FormField label="Categoria">
            <input value={form.linha} onChange={(e) => set("linha", e.target.value)} placeholder="Ex.: Impressos" className={formControlClassName} />
          </FormField>
          <FormField label="Unidade de venda">
            <input value={form.unidade_venda} onChange={(e) => set("unidade_venda", e.target.value)} placeholder="Ex.: milheiro" className={formControlClassName} />
          </FormField>
          <FormField label="Especificação" className="md:col-span-2">
            <input value={form.especificacao} onChange={(e) => set("especificacao", e.target.value)} placeholder="Ex.: 10 × 15 cm" className={formControlClassName} />
          </FormField>
          <FormField label="Preço de venda (R$)">
            <input type="number" min="0" step="0.01" value={form.preco} onChange={(e) => set("preco", e.target.value)} className={formControlClassName} />
          </FormField>
          <FormField label="Custo (R$)">
            <input type="number" min="0" step="0.01" value={form.custo_interno} onChange={(e) => set("custo_interno", e.target.value)} className={formControlClassName} />
          </FormField>
          <FormField label="Observação" className="md:col-span-2">
            <textarea rows={2} value={form.resumo_comercial} onChange={(e) => set("resumo_comercial", e.target.value)} className={`${formControlClassName} resize-none`} />
          </FormField>
          <FormField label="Status">
            <select value={form.status} onChange={(e) => set("status", e.target.value)} className={formControlClassName}>
              <option value="ativo">Ativo</option>
              <option value="inativo">Inativo</option>
              <option value="rascunho">Rascunho</option>
            </select>
          </FormField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div>
            {item?.id ? (
              item.arquivado === true
                ? <button type="button" disabled={busy} onClick={handleRestore} className="text-sm font-semibold text-next-cyan">Restaurar</button>
                : <button type="button" disabled={busy} onClick={handleArchive} className="text-sm font-semibold text-amber-400">Arquivar</button>
            ) : null}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm">Cancelar</button>
            <button type="submit" disabled={busy || !form.nome_produto.trim()} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saveCatalogo.isPending ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </div>
      </form>
    </BaseModal>
  );
}
