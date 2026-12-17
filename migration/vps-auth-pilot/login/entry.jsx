import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import EntrarOSLayout, { LoginBackLink, LoginPrimaryButton } from '@/pages/EntrarOSLayout';
import '@/index.css';
import { checkNativeLoginSession, nativePasswordLogin, readNativeLoginOptions, startNativeSocialProvider, startNativeFirstAccess, startNativePlatformPrincipal } from '../native-login-client.mjs';

const messages = {
  invalid_input: 'Confere o e-mail e a senha.',
  invalid_credentials: 'E-mail ou senha inválidos.',
  rate_limited: 'Muitas tentativas. Aguarda um pouco e tenta de novo.',
  unavailable: 'Não foi possível entrar agora. Tenta novamente.',
};
const inputStyle = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base text-[#111827] caret-[#111827] [color-scheme:light] autofill:[-webkit-text-fill-color:#111827] focus-visible:outline focus-visible:outline-2 focus-visible:outline-next-cyan';

const googleOnly = document.documentElement.dataset.staffLoginPolicy === 'google-only';

function NativeLogin() {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [providers, setProviders] = useState([]);
  const [showFirstAccess, setShowFirstAccess] = useState(false);
  const [firstAccess, setFirstAccess] = useState(false);
  const [platformPrincipal, setPlatformPrincipal] = useState(false);
  const invitationField = useRef(null);
  const [socialMessage, setSocialMessage] = useState('');
  const submitLock = useRef(null);
  const emailField = useRef(null);
  const passwordField = useRef(null);
  const touched = useRef(false);
  useEffect(() => {
    const initial = new AbortController();
    void checkNativeLoginSession({ signal: initial.signal }).then(found => {
      if (found && !initial.signal.aborted && !touched.current) window.location.replace('/os');
    });
    void readNativeLoginOptions({signal:initial.signal}).then(options=>{
      if(!initial.signal.aborted){setProviders(options.providers);setFirstAccess(options.firstAccess);setPlatformPrincipal(options.platformPrincipal===true);}
    });
    return () => { initial.abort(); submitLock.current?.abort(); };
  }, []);
  useEffect(() => { if (expanded) emailField.current?.focus(); }, [expanded]);

  async function submit(event) {
    event.preventDefault();
    if (googleOnly || submitLock.current) return;
    const attempt = new AbortController();
    submitLock.current = attempt;
    setBusy(true);
    setMessage('');
    const pass = passwordField.current.value;
    passwordField.current.value = '';
    const result = await nativePasswordLogin(emailField.current.value, pass, { signal: attempt.signal });
    if (attempt.signal.aborted) return;
    if (result === 'authenticated') {
      window.location.replace('/os');
      return;
    }
    submitLock.current = null;
    setBusy(false);
    setMessage(messages[result] || messages.unavailable);
    passwordField.current?.focus();
  }

  useEffect(() => { if (showFirstAccess) invitationField.current?.focus(); }, [showFirstAccess]);

  async function social(provider, invitation, platform = false) {
    if (submitLock.current || (platform && !platformPrincipal)) return;
    touched.current = true;
    const attempt = new AbortController();
    submitLock.current = attempt;
    setBusy(true);
    setSocialMessage('');
    const url = platform ? await startNativePlatformPrincipal({signal:attempt.signal})
      : invitation===undefined ? await startNativeSocialProvider(provider,{signal:attempt.signal})
      : await startNativeFirstAccess(invitation,{signal:attempt.signal});
    if (attempt.signal.aborted) return;
    if (url) { window.location.assign(url); return; }
    submitLock.current = null;
    setBusy(false);
    setSocialMessage(invitation===undefined?'Não foi possível iniciar este login. Tenta novamente.':'Não foi possível iniciar o primeiro acesso. Confere o código do convite.');
    if(invitation!==undefined)invitationField.current?.focus();
  }
  const providerLabels={google:'Google'};
  return <EntrarOSLayout backLink={<LoginBackLink />} action={<>{!googleOnly && (expanded ? (
    <form id="staff-password" className="mt-6 space-y-3" onSubmit={submit}>
      <label htmlFor="staff-email" className="block text-xs font-semibold text-white/70">
        E-mail
        <input ref={emailField} id="staff-email" className={inputStyle} type="email" autoComplete="username" maxLength={254} readOnly={busy} required />
      </label>
      <label htmlFor="staff-password-value" className="block text-xs font-semibold text-white/70">
        Senha
        <input ref={passwordField} id="staff-password-value" className={inputStyle} type="password" autoComplete="current-password" maxLength={256} readOnly={busy} required />
      </label>
      <p role="status" aria-live="polite" className="text-sm text-white/80">{message}</p>
      <LoginPrimaryButton type="submit" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</LoginPrimaryButton>
    </form>
  ) : <LoginPrimaryButton expanded={false} disabled={busy} onClick={() => { touched.current = true; setExpanded(true); }} />)}
    {googleOnly && providers.length===0 && <p role="status" className="mt-5 text-sm text-white/80">Entre com a conta Google autorizada pela sua empresa.</p>}
    {providers.length>0 && <div className="mt-5 space-y-2">
      <p className="text-xs text-white/60">{googleOnly ? 'Use a conta Google autorizada' : 'Ou entra com uma conta vinculada'}</p>
      {providers.map(provider=><button key={provider} type="button" disabled={busy} onClick={()=>void social(provider)} className="w-full rounded-xl border border-white/20 px-3 py-3 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-60">Entrar com {providerLabels[provider]}</button>)}
      {platformPrincipal && <button type="button" disabled={busy} onClick={()=>void social('google',undefined,true)} className="w-full rounded-xl border border-white/20 px-3 py-3 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-60">Entrar como superadmin com Google</button>}
      {firstAccess && (showFirstAccess ? <form className="space-y-2" onSubmit={event=>{
        event.preventDefault();
        if(submitLock.current)return;
        const invitation=invitationField.current.value.trim();
        invitationField.current.value='';
        void social('google',invitation);
      }}>
        <label htmlFor="staff-invitation" className="block text-xs font-semibold text-white/70">
          Código do convite da empresa
          <input ref={invitationField} id="staff-invitation" className={inputStyle} type="password" autoComplete="off"
            autoCapitalize="none" spellCheck={false} maxLength={164} readOnly={busy} required />
        </label>
        <button type="submit" disabled={busy} className="w-full rounded-xl border border-white/20 px-3 py-3 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-60">Vincular minha conta Google</button>
        <button type="button" disabled={busy} onClick={()=>{setShowFirstAccess(false);setSocialMessage('');}} className="py-2 text-sm font-semibold text-white/80">Voltar</button>
      </form> : <button type="button" disabled={busy} onClick={()=>{touched.current=true;setSocialMessage('');setShowFirstAccess(true);}} className="py-2 text-sm font-semibold text-white underline">Primeiro acesso</button>)}
      <p role="status" aria-live="polite" className="text-sm text-white/80">{socialMessage}</p>
    </div>}
  </>} />;
}

createRoot(document.getElementById('root')).render(<NativeLogin />);
