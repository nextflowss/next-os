import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, MessageCircle, RefreshCw, Send, Webhook } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { whatsappIntegrationService } from "@/services/whatsapp/whatsapp-integration.service";

export function WhatsAppIntegrationPanel() {
  const { isPlatformAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [webhookConfigured, setWebhookConfigured] = useState(false);

  const load = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setLoading(true);
    try {
      setData(await whatsappIntegrationService.status());
    } catch (error) {
      setData({ error: error?.message || "Não foi possível consultar a Uazapi." });
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdmin]);

  useEffect(() => { void load(); }, [load]);

  if (!isPlatformAdmin) return null;

  const configureWebhook = async () => {
    setBusy("webhook");
    try {
      await whatsappIntegrationService.configureWebhook();
      setWebhookConfigured(true);
      toast.success("Webhook da Uazapi configurado para o Next OS.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível configurar o webhook.");
    } finally {
      setBusy("");
    }
  };

  const sendTest = async () => {
    if (!phone.trim()) {
      toast.error("Informe o número que deve receber a mensagem de teste.");
      return;
    }
    setBusy("test");
    try {
      await whatsappIntegrationService.sendTest(phone);
      toast.success("Mensagem de teste enviada pela Uazapi.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível enviar a mensagem de teste.");
    } finally {
      setBusy("");
    }
  };

  const connected = data?.connected === true;

  return (
    <section className="os-config-card mt-6 rounded-2xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-500/10 text-green-400">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">WhatsApp · Uazapi</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
              Piloto da instância principal da Next. Os tokens ficam somente no backend do Base44 e não são enviados ao navegador.
            </p>
          </div>
        </div>
        {loading ? (
          <span className="text-xs text-muted-foreground">Verificando...</span>
        ) : connected ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-400">
            <CheckCircle2 className="h-3.5 w-3.5" /> Conectado
          </span>
        ) : (
          <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
            {data?.status || "Indisponível"}
          </span>
        )}
      </div>

      {data?.error ? (
        <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">{data.error}</p>
      ) : null}

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-background/40 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Provedor</p>
          <p className="mt-1 text-sm font-bold text-foreground">Uazapi</p>
        </div>
        <div className="rounded-xl border border-border bg-background/40 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Instância</p>
          <p className="mt-1 truncate text-sm font-bold text-foreground">{data?.instance_name || "—"}</p>
        </div>
        <div className="rounded-xl border border-border bg-background/40 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Número conectado</p>
          <p className="mt-1 text-sm font-bold text-foreground">{data?.number_last4 ? `final ${data.number_last4}` : "—"}</p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={() => void load()} disabled={loading || Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar status
        </button>
        <button type="button" onClick={configureWebhook} disabled={!connected || Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-next-cyan/25 bg-next-cyan/10 px-4 py-2.5 text-sm font-semibold text-next-cyan disabled:opacity-50">
          <Webhook className="h-4 w-4" /> {webhookConfigured ? "Webhook configurado" : "Configurar webhook"}
        </button>
      </div>

      <div className="mt-5 rounded-xl border border-border bg-secondary/30 p-4">
        <p className="text-xs font-semibold text-foreground">Mensagem de teste</p>
        <p className="mt-1 text-[11px] leading-5 text-muted-foreground">Informe um número com DDD. O backend normaliza para o formato brasileiro e envia uma mensagem fixa de validação.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="(98) 99999-9999" className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground" />
          <button type="button" onClick={sendTest} disabled={!connected || Boolean(busy)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            <Send className="h-4 w-4" /> Enviar teste
          </button>
        </div>
      </div>

      <p className="mt-4 text-[11px] leading-5 text-muted-foreground">Nesta fase a instância é exclusiva da empresa da plataforma. A ligação de números próprios para cada tenant será feita depois do piloto, sem reutilizar este token entre empresas.</p>
    </section>
  );
}
