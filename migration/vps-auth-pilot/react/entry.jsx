import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import ClientPortalLoginShell from '../../../src/features/client/ClientPortalLoginShell.jsx';
import logo from '../../../public/next-logo-white.webp?inline';
import '../../../src/index.css';
import './portal.css';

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
const read=path=>api+path+'?'+query;
const versionId=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const versionDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});

async function access(signal){
  const r=await fetch(read('access'),{cache:'no-store',redirect:'error',signal});
  if(r.status===403)return null;
  if(!r.ok)throw Error();
  const data=await r.json();
  if(data?.authenticated!==true||typeof data.clientPdfAvailable!=='boolean')throw Error();
  if(data.clientPdfVersions!==undefined&&(!Array.isArray(data.clientPdfVersions)||data.clientPdfVersions.length>100
    ||data.clientPdfVersions.some(v=>!v||typeof v.id!=='string'||!versionId.test(v.id)||typeof v.approvedAt!=='string'||!Number.isFinite(Date.parse(v.approvedAt)))
    ||new Set(data.clientPdfVersions.map(v=>v.id)).size!==data.clientPdfVersions.length))throw Error();
  return data;
}
function Portal(){
  const [state,setState]=useState(usable?'loading':'no-link');
  const [note,setNote]=useState(usable?'Verificando acesso…':'Abra o link de acesso que você recebeu.');
  const [identifier,setIdentifier]=useState('');
  const [pin,setPin]=useState('');
  const [clientPdf,setClientPdf]=useState(false);
  const [versions,setVersions]=useState(null);
  const [contract,setContract]=useState(null);
  const [busy,setBusy]=useState(false);
  const activeAction=useRef(false);
  const input=useRef(null);
  const initial=useRef(null);
  function open(data){setClientPdf(data.clientPdfAvailable);setVersions(data.clientPdfVersions??null);setState('inside');setNote('Acesso confirmado.');}
  useEffect(()=>{
    if(!usable)return;
    const abort=new AbortController();
    void access(abort.signal).then(data=>{
      if(abort.signal.aborted)return;
      if(data)open(data);
      else{setState('login');setNote('');}
    }).catch(()=>{if(!abort.signal.aborted){setState('login');setNote('Portal indisponível. Tente novamente.');}});
    return ()=>abort.abort();
  },[]);
  useEffect(()=>{if(state==='login')(byId?initial:input).current?.focus();},[state]);
  useEffect(()=>{
    if(state!=='inside')return;
    const abort=new AbortController();
    void fetch(read('contract'),{cache:'no-store',redirect:'error',signal:abort.signal})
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
      const r=await fetch(api+'pin?'+cycleQuery,{method:'POST',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(byId?{identifier,pin}:{link,pin})});
      if(!r.ok){setNote(r.status===403?(byId?'Dados não aceitos ou acesso indisponível.':'PIN não aceito ou acesso indisponível.'):'Portal indisponível. Tente novamente.');return;}
      const data=await access();
      if(!data)throw Error();
      open(data);
    }catch{setNote('Não foi possível confirmar o acesso. Tente novamente.');}
    finally{setPin('');setBusy(false);activeAction.current=false;}
  }
  async function leave(){
    if(activeAction.current)return;
    activeAction.current=true;setBusy(true);
    try{
      const r=await fetch(api+'leave',{method:'POST',cache:'no-store',redirect:'error'});
      if(!r.ok)throw Error();
      setContract(null);setClientPdf(false);setVersions(null);setIdentifier('');setState('login');setNote('Sessão encerrada neste navegador.');
    }catch{setNote('Não foi possível sair. Tente novamente.');}
    finally{setBusy(false);activeAction.current=false;}
  }
  return <ClientPortalLoginShell
    logo={<img src={logo} className="h-6 w-auto" alt="Next" />}
    heading={state==='inside'?'Seus materiais':'Portal do Cliente'}
    description={state==='inside'?'Consulte os arquivos liberados para este acesso.':byId?'Use seu e-mail, CPF ou CNPJ e o PIN de acesso.':'Digite o PIN do link que você recebeu.'}
  >
    {note&&<p className="native-portal-note" role="status">{note}</p>}
    {state==='login'&&<form className="native-portal-form" onSubmit={signIn}>
      {byId&&<label>E-mail, CPF ou CNPJ
        <input ref={initial} type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} value={identifier}
          onChange={e=>setIdentifier(e.target.value)} required />
      </label>}
      <label>PIN de acesso
        <input ref={input} type="password" autoComplete="off" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={pin}
          onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,4))} required />
      </label>
      <button type="submit" disabled={busy}>Entrar</button>
    </form>}
    {state==='inside'&&<section className="native-portal-files" aria-label="Arquivos do cliente">
      <h2>Teu roteiro</h2>
      {!clientPdf?<p>Nenhum roteiro do cliente liberado neste acesso.</p>:versions?
        <ul>{versions.map(({id,approvedAt},index)=><li key={id}>
          <a href={read('client.pdf')+'&version='+id} download>Baixar roteiro {index+1} · aprovado em {versionDate.format(new Date(approvedAt))}</a>
        </li>)}</ul>:<a href={read('client.pdf')} download>Baixar roteiro do cliente</a>}
      {contract&&<section aria-label="Contrato">
        <h2>Contrato</h2><p>Versão {contract.version}</p>
        <p>{contract.accepted?'Aceite registrado nesta versão.':'Esta versão ainda não tem aceite.'}</p>
        <a href={api+'contract.pdf?'+documentQuery} download>Baixar contrato</a>
        {contract.receiptAvailable&&<a href={api+'receipt.pdf?'+documentQuery} download>Baixar comprovante de aceite</a>}
      </section>}
      <button type="button" onClick={leave} disabled={busy}>Sair deste navegador</button>
    </section>}
  </ClientPortalLoginShell>;
}
createRoot(document.getElementById('root')).render(<Portal/>);
