import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';

const locationQuery=new URL(location.href).searchParams;
const link=location.pathname.startsWith('/acompanhar/')
  ? location.pathname.slice('/acompanhar/'.length)
  : locationQuery.get('link');
const byId=link===null;
const usable=byId||/^[A-Za-z0-9_-]{1,120}$/.test(link??'');
const query=new URLSearchParams(byId?{}:{link:link??''});
const cycleQuery=new URLSearchParams();
for(const c of locationQuery.getAll('c')){query.append('c',c);cycleQuery.append('c',c);}
const api='/pilot/portal/';

function Portal(){
  const [state,setState]=useState(usable?'loading':'no-link');
  const [note,setNote]=useState(usable?'Verificando acesso…':'Abra o link de acesso que você recebeu.');
  const [identifier,setIdentifier]=useState('');
  const [pin,setPin]=useState('');
  const [contract,setContract]=useState(null);
  const [busy,setBusy]=useState(false);
  const activeAction=useRef(false);
  const input=useRef(null);
  const initial=useRef(null);
  useEffect(()=>{
    if(!usable)return;
    const abort=new AbortController();
    void fetch(api+'access?'+query,{cache:'no-store',signal:abort.signal})
      .then(r=>{
        if(abort.signal.aborted)return;
        setState(r.ok?'inside':'login');
        setNote(r.ok?'Acesso confirmado.':r.status===403?(byId?'Informe seu e-mail, CPF ou CNPJ e o PIN.':'Digite o PIN de 4 números.'):'Portal indisponível. Tente novamente.');
      })
      .catch(()=>{if(!abort.signal.aborted){setState('login');setNote('Sem conexão. Tente novamente.');}});
    return ()=>abort.abort();
  },[]);
  useEffect(()=>{if(state==='login')(byId?initial:input).current?.focus();},[state]);
  useEffect(()=>{
    if(state!=='inside'){setContract(null);return;}
    const abort=new AbortController();
    void fetch(api+'contract?'+query,{cache:'no-store',signal:abort.signal})
      .then(r=>r.ok?r.json():null)
      .then(row=>{if(!abort.signal.aborted)setContract(row);})
      .catch(()=>{if(!abort.signal.aborted)setContract(null);});
    return ()=>abort.abort();
  },[state]);
  const documentQuery=contract?new URLSearchParams(query):null;
  if(documentQuery)documentQuery.set('document',contract.documentId);
  async function signIn(e){
    e.preventDefault();
    if(activeAction.current||!/^\d{4}$/.test(pin))return;
    activeAction.current=true;setBusy(true);
    try{
      const r=await fetch(api+'pin?'+cycleQuery,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(byId?{identifier,pin}:{link,pin})});
      setState(r.ok?'inside':'login');
      setNote(r.ok?'Acesso confirmado.':r.status===403?(byId?'Dados não aceitos ou acesso indisponível.':'PIN não aceito ou acesso indisponível.'):'Portal indisponível. Tente novamente.');
    }catch{setNote('Sem conexão. Tente novamente.');}
    finally{setPin('');setBusy(false);activeAction.current=false;}
  }
  async function leave(){
    if(activeAction.current)return;
    activeAction.current=true;setBusy(true);
    try{
      const r=await fetch(api+'leave',{method:'POST',cache:'no-store'});
      if(!r.ok)throw Error();
      setState('login');setNote('Sessão encerrada neste navegador.');
    }catch{setNote('Não foi possível sair. Tente novamente.');}
    finally{setBusy(false);activeAction.current=false;}
  }
  return <main>
    <small>Next OS · Ambiente de teste</small>
    <h1>Portal do Cliente</h1>
    <p role="status" aria-live="polite">{note}</p>
    {state==='login'&&<form onSubmit={signIn}>
      {byId&&<><label htmlFor="identifier">E-mail, CPF ou CNPJ</label>
      <input ref={initial} id="identifier" type="text" autoComplete="username" maxLength={254} value={identifier}
        onChange={e=>setIdentifier(e.target.value)} required /></>}
      <label htmlFor="pin">PIN de acesso</label>
      <input ref={input} id="pin" type="password" autoComplete="off" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={pin}
        onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,4))} required />
      <button type="submit" disabled={busy}>Entrar</button>
    </form>}
    {state==='inside'&&<section aria-label="Arquivos do cliente">
      <h2>Teu roteiro</h2><a href={api+'client.pdf?'+query} download>Baixar roteiro do cliente</a>
      {contract&&<section aria-label="Contrato">
        <h2>Contrato</h2><p>Versão {contract.version}</p>
        <p>{contract.accepted?'Aceite registrado nesta versão.':'Esta versão ainda não tem aceite.'}</p>
        <a href={api+'contract.pdf?'+documentQuery} download>Baixar contrato</a>
        {contract.receiptAvailable&&<a href={api+'receipt.pdf?'+documentQuery} download>Baixar comprovante de aceite</a>}
      </section>}
      <button id="leave" type="button" onClick={leave} disabled={busy}>Sair deste navegador</button>
    </section>}
  </main>;
}
createRoot(document.getElementById('root')).render(<Portal/>);
