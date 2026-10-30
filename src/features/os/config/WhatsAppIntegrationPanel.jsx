import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Link2, MessageCircle, QrCode, RefreshCw, Send, Smartphone, Unplug, Webhook } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { whatsappIntegrationService } from "@/services/whatsapp/whatsapp-integration.service";

function qrImageSource(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("data:image/") || raw.startsWith("https://") || raw.startsWith("http://")) return raw;
  if (raw.length > 300 && /^[A-Za-z0-9+/=\r\n]+$/.test(raw)) return `data:image/png;base64,${raw.replace(/\s/g, "")}`;
  return "";
}

export function WhatsAppIntegrationPanel() {
  const { isAdmin, isPlatformAdmin, empresaNome } = useAuth();
  const [data, setData] = useState(null);
  const [pairing, setPairing] = useState(null);
  const [pairingPhone, setPairingPhone] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [showPairingPhone, setShowPairingPhone] = useState(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const status = await whatsappIntegrationService.status();
      setData(status);
      if (status?.connection?.connected) {
        setPairing(null);
      } else if (status?.pairing?.qrCode || status?.pairing?.pairingCode) {
        setPairing(status.pairing);
      }
      return status;
    } catch (error) {
      if (!quiet) toast.error(error?.message || "Não foi possível consultar o WhatsApp.");
      return null;
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!data?.connection || !["pending", "connecting", "disconnected"].includes(data.connection.status) || !pairing) return undefined;
    const timer = window.setInterval(async () => {
      try {
        const refreshed = await whatsappIntegrationService.refreshStatus();
        setData((current) => current ? { ...current, connection: refreshed.connection } : current);
        if (refreshed?.connection?.connected) {
          setPairing(null);
          toast.success("WhatsApp conectado à empresa.");
        } else if (refreshed?.pairing?.qrCode || refreshed?.pairing?.pairingCode) {
          setPairing(refreshed.pairing);
        }
      } catch {
        // O botão Atualizar status continua disponível para recuperação manual.
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [data?.connection?.status, pairing]);

  const connection = data?.connection;
  const connected = connection?.connected === true;
  const qrSrc = useMemo(() => qrImageSource(pairing?.qrCode), [pairing?.qrCode]);

  if (!isAdmin && !connection) return null;

  const provision = async () => {
    setBusy("provision");
    try {
      const result = await whatsappIntegrationService.provision();
      setData((current) => current ? { ...current, connection: result.connection } : current);
      const connectedResult = await whatsappIntegrationService.startQrConnection();
      setData((current) => current ? { ...current, connection: connectedResult.connection } : current);
      setPairing(connectedResult.pairing || null);
      setShowPairingPhone(false);
      toast.success("Instância preparada. Escaneie o QR Code para conectar.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível preparar a conexão do WhatsApp.");
    } finally {
      setBusy("");
    }
  };

  const startQr = async () => {
    setBusy("qr");
    try {
      const result = await whatsappIntegrationService.startQrConnection();
      setData((current) => current ? { ...current, connection: result.connection } : current);
      setPairing(result.pairing || null);
      setShowPairingPhone(false);
    } catch (error) {
      toast.error(error?.message || "Não foi possível gerar o QR Code.");
    } finally {
      setBusy("");
    }
  };

  const startPairing = async () => {
    if (!pairingPhone.trim()) {
      toast.error("Informe o número com DDD para gerar o código.");
      return;
    }
    setBusy("pairing");
    try {
      const result = await whatsappIntegrationService.startPairingConnection(pairingPhone);
      setData((current) => current ? { ...current, connection: result.connection } : current);
      setPairing(result.pairing || null);
      toast.success("Código de pareamento solicitado.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível gerar o código de pareamento.");
    } finally {
      setBusy("");
    }
  };

  const refresh = async () => {
    setBusy("refresh");
    try {
      const result = connection ? await whatsappIntegrationService.refreshStatus() : await whatsappIntegrationService.status();
      if (result?.connection) setData((current) => current ? { ...current, connection: result.connection } : current);
      else setData(result);
      if (result?.connection?.connected) {
        setPairing(null);
      } else if (result?.pairing?.qrCode || result?.pairing?.pairingCode) {
        setPairing(result.pairing);
      }
    } catch (error) {
      toast.error(error?.message || "Não foi possível atualizar o status.");
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    const confirmed = window.confirm("Desconectar este WhatsApp? A sessão será encerrada e será necessário usar um novo QR Code ou código de pareamento para conectar novamente.");
    if (!confirmed) return;

    setBusy("disconnect");
    try {
      const result = await whatsappIntegrationService.disconnect();
      setPairing(null);
      setShowPairingPhone(false);
      setData((current) => current ? { ...current, connection: result.connection } : current);
      toast.success("WhatsApp desconectado. Será necessário um novo pareamento para reconectar.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível desconectar o WhatsApp.");
    } finally {
      setBusy("");
    }
  };

  const configureGlobalWebhook = async () => {
    setBusy("webhook");
    try {
      await whatsappIntegrationService.configureGlobalWebhook();
      toast.success("Webhook global configurado para todas as instâncias.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível configurar o webhook global.");
    } finally {
      setBusy("");
    }
  };

  const updateSetting = async (patch) => {
    const previous = connection;
    setData((current) => current ? { ...current, connection: { ...(current.connection || {}), ...patch } } : current);
    setBusy("settings");
    try {
      const result = await whatsappIntegrationService.updateSettings(patch);
      setData((current) => current ? { ...current, connection: result.connection } : current);
    } catch (error) {
      setData((current) => current ? { ...current, connection: previous } : current);
      toast.error(error?.message || "Não foi possível atualizar o WhatsApp.");
    } finally {
      setBusy("");
    }
  };

  const sendTest = async () => {
    if (!testPhone.trim()) {
      toast.error("Informe o número que deve receber a mensagem de teste.");
      return;
    }
    setBusy("test");
    try {
      await whatsappIntegrationService.sendTest(testPhone);
      toast.success("Mensagem de teste enviada.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível enviar a mensagem de teste.");
    } finally {
      setBusy("");
    }
  };

  return (
    <section id="whatsapp-integration" className="os-config-card mt-6 rounded-2xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-500/10 text-green-400"><MessageCircle className="h-5 w-5" /></div>
          <div>
            <h2 className="text-lg font-bold text-foreground">WhatsApp</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
              Cada empresa conecta o próprio número sem acessar a Uazapi. A instância é criada e vinculada ao tenant pelo backend do Next OS.
            </p>
            {empresaNome ? <p className="mt-1 text-[11px] text-muted-foreground">Empresa atual: <strong className="text-foreground">{empresaNome}</strong></p> : null}
          </div>
        </div>
        {loading ? <span className="text-xs text-muted-foreground">Verificando...</span> : connected ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-400">
            <CheckCircle2 className="h-3.5 w-3.5" /> Conectado
          </span>
        ) : (
          <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-semibold text-muted-foreground">{connection?.status || "Não conectado"}</span>
        )}
      </div>

      {!data?.serverConfigured ? (
        <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">A integração de WhatsApp da plataforma ainda não está disponível.</p>
      ) : null}
      {!connection && !data?.provisioningConfigured ? (
        <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">
          {isPlatformAdmin ? "Falta configurar NEXTOS_UAZAPI_ADMIN_TOKEN no backend para liberar novas conexões por empresa." : "A criação automática de novos números ainda não foi habilitada pela plataforma."}
        </p>
      ) : null}

      {connection ? (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-background/40 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Provedor</p>
              <p className="mt-1 text-sm font-bold text-foreground">Uazapi</p>
            </div>
            <div className="rounded-xl border border-border bg-background/40 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Instância</p>
              <p className="mt-1 truncate text-sm font-bold text-foreground">{connection.instanceName || "—"}</p>
            </div>
            <div className="rounded-xl border border-border bg-background/40 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Número conectado</p>
              <p className="mt-1 text-sm font-bold text-foreground">{connection.numberLast4 ? `final ${connection.numberLast4}` : "Aguardando pareamento"}</p>
            </div>
          </div>

          {connected ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <button type="button" disabled={!isAdmin || Boolean(busy)} onClick={() => void updateSetting({ agentEnabled: !connection.agentEnabled })}
                className={`flex items-center justify-between rounded-xl border p-3 text-left ${connection.agentEnabled ? "border-green-500/20 bg-green-500/10" : "border-border bg-secondary/40"} disabled:opacity-50`}>
                <span className="flex items-center gap-2 text-sm font-semibold text-foreground"><Smartphone className="h-4 w-4" />Agente / MCP pelo WhatsApp</span>
                <span className={`text-xs font-semibold ${connection.agentEnabled ? "text-green-400" : "text-muted-foreground"}`}>{connection.agentEnabled ? "Ativo" : "Bloqueado"}</span>
              </button>
              <button type="button" disabled={!isAdmin || Boolean(busy)} onClick={() => void updateSetting({ notificationsEnabled: !connection.notificationsEnabled })}
                className={`flex items-center justify-between rounded-xl border p-3 text-left ${connection.notificationsEnabled ? "border-green-500/20 bg-green-500/10" : "border-border bg-secondary/40"} disabled:opacity-50`}>
                <span className="flex items-center gap-2 text-sm font-semibold text-foreground"><Send className="h-4 w-4" />Notificações pelo WhatsApp</span>
                <span className={`text-xs font-semibold ${connection.notificationsEnabled ? "text-green-400" : "text-muted-foreground"}`}>{connection.notificationsEnabled ? "Ativas" : "Pausadas"}</span>
              </button>
            </div>
          ) : null}

          {!connected && isAdmin ? (
            <div className="mt-5 rounded-xl border border-border bg-secondary/30 p-4">
              <p className="text-sm font-semibold text-foreground">Conectar o número desta empresa</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Use QR Code ou código de pareamento. As credenciais da instância permanecem no backend.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={startQr} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  <QrCode className="h-4 w-4" /> Gerar QR Code
                </button>
                <button type="button" onClick={() => setShowPairingPhone((current) => !current)} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">
                  <Link2 className="h-4 w-4" /> Usar código
                </button>
              </div>
              {showPairingPhone ? (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input value={pairingPhone} onChange={(event) => setPairingPhone(event.target.value)} inputMode="tel" placeholder="(98) 99999-9999" className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground" />
                  <button type="button" onClick={startPairing} disabled={Boolean(busy)} className="rounded-xl border border-next-cyan/30 bg-next-cyan/10 px-4 py-2.5 text-sm font-semibold text-next-cyan disabled:opacity-50">Gerar código</button>
                </div>
              ) : null}
            </div>
          ) : null}

          {pairing ? (
            <div className="mt-5 rounded-xl border border-next-cyan/20 bg-next-cyan/[0.05] p-4">
              {qrSrc ? (
                <div className="flex flex-col items-center gap-3">
                  <img src={qrSrc} alt="QR Code para conectar o WhatsApp" className="h-64 w-64 rounded-xl bg-white p-3" />
                  <p className="text-xs text-muted-foreground">No WhatsApp, abra Aparelhos conectados e escaneie o QR Code.</p>
                </div>
              ) : null}
              {pairing.pairingCode ? (
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">Código de pareamento</p>
                  <p className="mt-2 select-all text-2xl font-black tracking-[0.18em] text-foreground">{pairing.pairingCode}</p>
                </div>
              ) : null}
              {!qrSrc && !pairing.pairingCode ? <p className="text-xs text-muted-foreground">A conexão foi iniciada. Atualize o status se o QR/código não aparecer.</p> : null}
            </div>
          ) : null}
        </>
      ) : isAdmin ? (
        <div className="mt-5">
          <button type="button" onClick={provision} disabled={Boolean(busy) || !data?.provisioningConfigured}
            className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            Conectar WhatsApp desta empresa
          </button>
        </div>
      ) : <p className="mt-4 text-xs text-muted-foreground">Somente o administrador da empresa pode conectar o WhatsApp.</p>}

      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={refresh} disabled={Boolean(busy) || loading} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${busy === "refresh" ? "animate-spin" : ""}`} /> Atualizar status
        </button>
        {isPlatformAdmin && data?.adminTokenConfigured ? (
          <button type="button" onClick={configureGlobalWebhook} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-next-cyan/25 bg-next-cyan/10 px-4 py-2.5 text-sm font-semibold text-next-cyan disabled:opacity-50">
            <Webhook className="h-4 w-4" /> Reconfigurar webhook global
          </button>
        ) : null}
        {connected && isAdmin ? (
          <button type="button" onClick={disconnect} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-sm font-semibold text-red-400 disabled:opacity-50">
            <Unplug className="h-4 w-4" /> Desconectar WhatsApp
          </button>
        ) : null}
      </div>

      {connected && isAdmin ? (
        <div className="mt-5 rounded-xl border border-border bg-secondary/30 p-4">
          <p className="text-xs font-semibold text-foreground">Mensagem de teste</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input value={testPhone} onChange={(event) => setTestPhone(event.target.value)} inputMode="tel" placeholder="(98) 99999-9999" className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground" />
            <button type="button" onClick={sendTest} disabled={Boolean(busy)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <Send className="h-4 w-4" /> Enviar teste
            </button>
          </div>
        </div>
      ) : null}

      <p className="mt-4 text-[11px] leading-5 text-muted-foreground">
        O agente só aceita números explicitamente autorizados no cadastro de usuários desta empresa. Mensagens de grupos e mensagens da própria API são ignoradas.
      </p>
    </section>
  );
}
