import { useEffect, useState } from "react";
import { Building2, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { formControlClassName, FormField } from "@/components/shared/FormField";
import { contractDocumentService } from "@/services/contratos/contract-document.service";
import { invalidateAICache } from "@/features/os/roteiros/aiHistoryCache";
import { CompanyLogoUploader } from "./CompanyLogoUploader";

const EMPTY = {
  razao_social: "", nome_fantasia: "", cpf_cnpj: "", endereco: "", numero: "",
  complemento: "", bairro: "", cidade: "São Luís", uf: "MA", cep: "", email: "",
  telefone: "", representante_nome: "", foro_padrao: "São Luís, Maranhão", logo_url: "",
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
      .catch((error) => toast.error(error.message || "Não foi possível carregar os dados jurídicos."))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (window.location.hash !== "#company-legal-settings-title") return undefined;
    const timer = window.setTimeout(() => document.getElementById("company-legal-settings-title")?.scrollIntoView({ block: "start" }), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const save = async () => {
    setSaving(true);
    try {
      const payload = Object.fromEntries(Object.keys(EMPTY).map((field) => [field, form[field]]));
      const result = await contractDocumentService.updateCompanySettings(payload);
      setForm({ ...EMPTY, ...(result?.settings || {}) });
      void invalidateAICache("legal-notice", "settings");
      if (result?.warnings?.length) toast.warning(result.warnings[0]);
      else toast.success("Dados jurídicos atualizados.");
    } catch (error) {
      toast.error(error.message || "Não foi possível salvar os dados jurídicos.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="os-config-card mt-6 rounded-2xl border border-next-purple/20 bg-card p-6" aria-labelledby="company-legal-settings-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-next-purple" />
            <h2 id="company-legal-settings-title" className="text-lg font-bold text-foreground">Empresa, logotipo e dados jurídicos</h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Identidade da empresa usada em roteiros, propostas, contratos e no portal do cliente. Somente ADMIN pode alterar.</p>
        </div>
        <button type="button" onClick={() => void save()} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl bg-next-purple px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {saving ? "Salvando..." : "Salvar dados"}
        </button>
      </div>

      {loading ? <p className="mt-5 text-sm text-muted-foreground">Carregando...</p> : (
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
          <FormField label="Razão social" required><input value={form.razao_social} onChange={set("razao_social")} className={formControlClassName}/></FormField>
          <FormField label="Nome fantasia"><input value={form.nome_fantasia} onChange={set("nome_fantasia")} className={formControlClassName}/></FormField>
          <FormField label="CPF/CNPJ" required><input value={form.cpf_cnpj} onChange={set("cpf_cnpj")} className={formControlClassName}/></FormField>
          <FormField label="Representante"><input value={form.representante_nome} onChange={set("representante_nome")} className={formControlClassName}/></FormField>
          <FormField label="Endereço" required><input value={form.endereco} onChange={set("endereco")} className={formControlClassName}/></FormField>
          <FormField label="Número" required><input value={form.numero} onChange={set("numero")} className={formControlClassName}/></FormField>
          <FormField label="Complemento"><input value={form.complemento} onChange={set("complemento")} className={formControlClassName}/></FormField>
          <FormField label="Bairro"><input value={form.bairro} onChange={set("bairro")} className={formControlClassName}/></FormField>
          <FormField label="Cidade" required><input value={form.cidade} onChange={set("cidade")} className={formControlClassName}/></FormField>
          <FormField label="UF" required><input value={form.uf} onChange={set("uf")} maxLength={2} className={formControlClassName}/></FormField>
          <FormField label="CEP" required><input value={form.cep} onChange={set("cep")} className={formControlClassName}/></FormField>
          <FormField label="Foro padrão" required><input value={form.foro_padrao} onChange={set("foro_padrao")} placeholder="São Luís, Maranhão" className={formControlClassName}/></FormField>
          <FormField label="E-mail"><input type="email" value={form.email} onChange={set("email")} className={formControlClassName}/></FormField>
          <FormField label="Telefone"><input value={form.telefone} onChange={set("telefone")} className={formControlClassName}/></FormField>
          <CompanyLogoUploader value={form.logo_url} disabled={saving} onChange={(logo_url) => setForm((current) => ({ ...current, logo_url }))} />
        </div>
      )}
      <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">A geração será bloqueada enquanto identificação legal, CPF/CNPJ, endereço mínimo ou foro estiverem ausentes. Nenhum valor é preenchido automaticamente.</p>
    </section>
  );
}
