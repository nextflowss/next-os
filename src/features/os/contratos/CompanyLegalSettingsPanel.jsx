import { useEffect, useState } from "react";
import { Building2, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { formControlClassName, FormField } from "@/components/shared/FormField";
import { contractDocumentService } from "@/services/contratos/contract-document.service";

const EMPTY = {
  razao_social: "", nome_fantasia: "", cpf_cnpj: "", endereco: "", numero: "",
  complemento: "", bairro: "", cidade: "S?o Lu?s", uf: "MA", cep: "", email: "",
  telefone: "", representante_nome: "", foro_padrao: "S?o Lu?s, Maranh?o", logo_url: "",
};

export function CompanyLegalSettingsPanel() {
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    contractDocumentService.getCompanySettings()
      .then((settings) => {
        if (active) setForm({
          ...EMPTY,
          ...settings,
          cidade: settings?.cidade || EMPTY.cidade,
          uf: settings?.uf || EMPTY.uf,
          foro_padrao: settings?.foro_padrao || EMPTY.foro_padrao,
        });
      })
      .catch((error) => toast.error(error.message || "N?o foi poss?vel carregar os dados jur?dicos."))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const save = async () => {
    setSaving(true);
    try {
      const payload = Object.fromEntries(Object.keys(EMPTY).map((field) => [field, form[field]]));
      const result = await contractDocumentService.updateCompanySettings(payload);
      setForm({ ...EMPTY, ...(result?.settings || {}) });
      if (result?.warnings?.length) toast.warning(result.warnings[0]);
      else toast.success("Dados jur?dicos atualizados.");
    } catch (error) {
      toast.error(error.message || "N?o foi poss?vel salvar os dados jur?dicos.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-6 rounded-2xl border border-next-purple/20 bg-card p-6" aria-labelledby="company-legal-settings-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-next-purple" />
            <h2 id="company-legal-settings-title" className="text-lg font-bold text-foreground">Dados jur?dicos da contratada</h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Usados nos contratos emitidos. Somente ADMIN pode consultar e alterar estes dados.</p>
        </div>
        <button type="button" onClick={() => void save()} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl bg-next-purple px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {saving ? "Salvando..." : "Salvar dados"}
        </button>
      </div>

      {loading ? <p className="mt-5 text-sm text-muted-foreground">Carregando...</p> : (
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
          <FormField label="Raz?o social" required><input value={form.razao_social} onChange={set("razao_social")} className={formControlClassName}/></FormField>
          <FormField label="Nome fantasia"><input value={form.nome_fantasia} onChange={set("nome_fantasia")} className={formControlClassName}/></FormField>
          <FormField label="CPF/CNPJ" required><input value={form.cpf_cnpj} onChange={set("cpf_cnpj")} className={formControlClassName}/></FormField>
          <FormField label="Representante"><input value={form.representante_nome} onChange={set("representante_nome")} className={formControlClassName}/></FormField>
          <FormField label="Endere?o" required><input value={form.endereco} onChange={set("endereco")} className={formControlClassName}/></FormField>
          <FormField label="N?mero" required><input value={form.numero} onChange={set("numero")} className={formControlClassName}/></FormField>
          <FormField label="Complemento"><input value={form.complemento} onChange={set("complemento")} className={formControlClassName}/></FormField>
          <FormField label="Bairro"><input value={form.bairro} onChange={set("bairro")} className={formControlClassName}/></FormField>
          <FormField label="Cidade" required><input value={form.cidade} onChange={set("cidade")} className={formControlClassName}/></FormField>
          <FormField label="UF" required><input value={form.uf} onChange={set("uf")} maxLength={2} className={formControlClassName}/></FormField>
          <FormField label="CEP" required><input value={form.cep} onChange={set("cep")} className={formControlClassName}/></FormField>
          <FormField label="Foro padr?o" required><input value={form.foro_padrao} onChange={set("foro_padrao")} placeholder="S?o Lu?s, Maranh?o" className={formControlClassName}/></FormField>
          <FormField label="E-mail"><input type="email" value={form.email} onChange={set("email")} className={formControlClassName}/></FormField>
          <FormField label="Telefone"><input value={form.telefone} onChange={set("telefone")} className={formControlClassName}/></FormField>
          <FormField label="URL do logo (reservada para vers?o futura)" className="md:col-span-2"><input type="url" value={form.logo_url} onChange={set("logo_url")} placeholder="A vers?o v1 sempre usa o wordmark NEXT. reproduz?vel." className={formControlClassName}/></FormField>
        </div>
      )}
      <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">A gera??o ser? bloqueada enquanto identifica??o legal, CPF/CNPJ, endere?o m?nimo ou foro estiverem ausentes. Nenhum valor ? preenchido automaticamente.</p>
    </section>
  );
}

