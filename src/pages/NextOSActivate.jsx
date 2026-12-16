import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Loader2, MailCheck, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";

export default function NextOSActivate({sales}) {
  const native=sales?.native===true;
  const instance=useId();
  const connecting=useRef(false);
  const [googleBusy,setGoogleBusy]=useState(false);
  const [googleError,setGoogleError]=useState('');
  const activation = useMemo(() => {
    if(native) return sales.readActivation(window.location.href);
    const params = new URLSearchParams(window.location.search);
    return {
      sessionId: params.get("session_id") || "",
      activationToken: params.get("activation_token") || "",
    };
  }, [native,sales]);
  const { sessionId, activationToken } = activation;
  useEffect(() => { document.title = "Ativar Next OS"; if(native) sales.scrubActivation(); }, [native,sales]);
  const query = useQuery({
    queryKey: native ? ["next-os-native-checkout-status",instance,sessionId] : ["next-os-checkout-status",sessionId,activationToken],
    ...(native?{gcTime:0,refetchOnWindowFocus:false}:{}),
    enabled: Boolean(sessionId && activationToken),
    queryFn: () => sales.status({sessionId,activationToken}),
    refetchInterval: (state) => state.state.data?.provisionado||(native&&state.state.data?.ativacaoDisponivel) ? false : 2000,
    retry: 2,
  });

  const data = query.data;
  const ready = Boolean(data?.provisionado && data?.empresaCriada);
  const eligible=native&&!ready&&!query.error&&data?.ativacaoDisponivel===true;
  const login = () => sales.goToLogin();
  const beginBuyerGoogle=async()=>{
    if(!eligible||connecting.current)return;
    connecting.current=true;
    setGoogleBusy(true);
    setGoogleError('');
    try{
      const {authorizeUrl}=await sales.startBuyerGoogle({sessionId,activationToken});
      window.location.assign(authorizeUrl);
    }catch(error){
      setGoogleError(error?.message||"Não foi possível iniciar o primeiro acesso agora.");
      connecting.current=false;
      setGoogleBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#050505] p-5 text-white">
      <div className="w-full max-w-xl rounded-3xl border border-white/10 bg-white/[.03] p-7 text-center shadow-2xl sm:p-10">
        {!sessionId || !activationToken ? (
          <><ShieldCheck className="mx-auto h-10 w-10 text-amber-300" /><h1 className="mt-5 text-2xl font-black">Link de ativação inválido</h1><p className="mt-2 text-sm text-white/50">{native?"Abra novamente o link de retorno do pagamento. Se seu acesso já estiver ativo, entre no Next OS.":"Não encontramos a sessão de pagamento."}</p><Link to="/next-os" className="mt-6 inline-flex rounded-xl bg-white px-5 py-3 text-sm font-bold text-black">Voltar aos planos</Link></>
        ) : eligible ? (
          <><ShieldCheck className="mx-auto h-10 w-10 text-next-cyan" /><h1 className="mt-5 text-2xl font-black">Confirme sua conta para continuar</h1><p className="mt-2 text-sm leading-6 text-white/50">Use no Google o mesmo e-mail informado no checkout. Seu acesso só estará liberado depois da confirmação da conta.</p><button type="button" disabled={googleBusy} onClick={beginBuyerGoogle} className="mt-6 rounded-xl bg-white px-5 py-3 text-sm font-bold text-black disabled:opacity-60">{googleBusy?"Abrindo Google...":"Confirmar conta Google"}</button>{googleError?<div role="alert" className="mt-4 text-sm text-red-300">{googleError}</div>:null}</>
        ) : query.isLoading || (!ready && !query.error) ? (
          <><Loader2 className="mx-auto h-10 w-10 animate-spin text-next-cyan" /><h1 className="mt-5 text-2xl font-black">Ativando seu teste grátis</h1><p className="mt-2 text-sm leading-6 text-white/50">Estamos aguardando o Stripe confirmar a assinatura e preparando o workspace da sua empresa. A primeira cobrança só acontece após os 7 dias de teste.</p></>
        ) : query.error ? (
          <><ShieldCheck className="mx-auto h-10 w-10 text-red-300" /><h1 className="mt-5 text-2xl font-black">Não conseguimos confirmar agora</h1><p className="mt-2 text-sm leading-6 text-white/50">Sua assinatura pode estar sendo processada pelo Stripe. {native?"Tente novamente por aqui em alguns instantes.":"Atualize esta página em alguns instantes."}</p><button onClick={() => query.refetch()} className="mt-6 rounded-xl bg-white px-5 py-3 text-sm font-bold text-black">Tentar novamente</button></>
        ) : (
          <><CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" /><h1 className="mt-5 text-3xl font-black">Seu Next OS está liberado</h1><p className="mt-3 text-sm leading-6 text-white/55">{native?"O workspace foi criado e o acesso do administrador está liberado.":<>O workspace foi criado e o acesso do administrador foi preparado para <strong className="text-white">{data.adminEmailMasked}</strong>.</>}</p><div className="mt-6 rounded-2xl border border-next-cyan/20 bg-next-cyan/10 p-4 text-left"><div className="flex gap-3"><MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-next-cyan" /><div><p className="text-sm font-bold">Primeiro acesso</p><p className="mt-1 text-xs leading-5 text-white/55">{native?"Use a conta vinculada à sua empresa no Next OS.":"Se você ainda não possui uma conta Base44, use o convite enviado ao seu e-mail para criar sua senha. Depois entre normalmente no Next OS."}</p></div></div></div><button onClick={login} className="mt-7 w-full rounded-2xl bg-next-pink px-5 py-3.5 text-sm font-bold">{native?"Entrar no Next OS":"Criar senha / Entrar no Next OS"}</button></>
        )}
      </div>
    </main>
  );
}
