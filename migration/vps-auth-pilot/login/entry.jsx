import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import EntrarOSLayout, { LoginBackLink, LoginPrimaryButton } from '@/pages/EntrarOSLayout';
import '@/index.css';
import { checkNativeLoginSession, nativePasswordLogin } from '../native-login-client.mjs';

const messages = {
  invalid_input: 'Confere o e-mail e a senha.',
  invalid_credentials: 'E-mail ou senha inválidos.',
  rate_limited: 'Muitas tentativas. Aguarda um pouco e tenta de novo.',
  unavailable: 'Não foi possível entrar agora. Tenta novamente.',
};
const inputStyle = 'mt-1 w-full rounded-xl border border-white/20 bg-white/[.04] px-3 py-3 text-base text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-next-cyan';

function NativeLogin() {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const submitLock = useRef(null);
  const emailField = useRef(null);
  const passwordField = useRef(null);
  const touched = useRef(false);
  useEffect(() => {
    const initial = new AbortController();
    void checkNativeLoginSession({ signal: initial.signal }).then(found => {
      if (found && !initial.signal.aborted && !touched.current) window.location.replace('/os');
    });
    return () => { initial.abort(); submitLock.current?.abort(); };
  }, []);
  useEffect(() => { if (expanded) emailField.current?.focus(); }, [expanded]);

  async function submit(event) {
    event.preventDefault();
    if (submitLock.current) return;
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

  return <EntrarOSLayout backLink={<LoginBackLink />} action={expanded ? (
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
  ) : <LoginPrimaryButton expanded={false} onClick={() => { touched.current = true; setExpanded(true); }} />} />;
}

createRoot(document.getElementById('root')).render(<NativeLogin />);
