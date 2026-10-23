import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { contractDocumentService } from "@/services/contratos/contract-document.service";
import { fetchAICached, getAISessionScope } from "@/features/os/roteiros/aiHistoryCache";

export function missingCompanyLegalSettings(settings) {
  if (!settings || typeof settings !== "object") return false;
  return ["razao_social", "cpf_cnpj", "endereco", "numero", "cidade", "uf", "cep", "foro_padrao"]
    .some((key) => !String(settings[key] || "").trim());
}

// Aviso somente quando ha pendencia confirmada; nenhum botao permanente no cabecalho.
export function ContractLegalNotice() {
  const { isAdmin, canAccessModule } = useAuth();
  const navigate = useNavigate();
  const allowed = Boolean(isAdmin && canAccessModule?.("configuracoes"));
  const scope = getAISessionScope();
  useEffect(() => {
    if (!allowed || !scope) return undefined;
    let active = true;
    void fetchAICached("legal-notice", "settings", () => contractDocumentService.getCompanySettings())
      .then((settings) => {
        if (!active || scope !== getAISessionScope() || !missingCompanyLegalSettings(settings)) return;
        toast.warning("Complete os dados jurídicos da empresa.", {
          id: `legal-notice:${scope}`,
          duration: 9000,
          action: { label: "Configurar", onClick: () => navigate("/os/config#company-legal-settings-title") },
        });
      })
      .catch(() => { /* Falha na consulta nao significa cadastro incompleto. */ });
    return () => { active = false; };
  }, [allowed, scope, navigate]);
  return null;
}
