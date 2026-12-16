// Native-only adapter. The provider never receives browser-supplied URLs, keys or filenames.
export const nativeTranscriptionMime = 'multipart/form-data';
const maximumAudio = 12 * 1024 * 1024;
const maximumMultipart = maximumAudio + 16384;
const maximumResponse = 256 * 1024;
const audioExtensions = new Map([
 ['audio/webm','webm'], ['audio/mp4','mp4'], ['audio/mpeg','mp3'], ['audio/mp3','mp3'],
 ['audio/wav','wav'], ['audio/ogg','ogg'], ['audio/flac','flac'], ['audio/x-m4a','m4a'], ['audio/m4a','m4a'],
]);
const validId = value => typeof value==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(value);
const messages = {
 INVALID_AUDIO:'Arquivo de áudio inválido ou maior que o limite permitido.',
 OPENAI_NOT_CONFIGURED:'A transcrição ainda não foi configurada.',
 OPENAI_RATE_LIMIT_EXCEEDED:'Muitas solicitações foram enviadas. Aguarde e tente novamente.',
 OPENAI_INSUFFICIENT_QUOTA:'A conta da API OpenAI está sem saldo ou limite de faturamento.',
 OPENAI_TRANSCRIPTION_MODEL_UNAVAILABLE:'O modelo de transcrição não está disponível para este projeto.',
 OPENAI_TIMEOUT:'A solicitação demorou mais que o esperado.',
 OPENAI_TRANSCRIPTION_FAILED:'Não foi possível transcrever este áudio.',
};
const error = (status,code) => Response.json({error:messages[code]??code,code},{status});

async function readProviderJson(response) {
 const reader=response.body?.getReader();
 if (!reader) return null;
 let length=0;
 const chunks=[];
 try {
  while(true) {
   const {done,value}=await reader.read();
   if(done) break;
   length+=value.byteLength;
   if(length>maximumResponse) { void reader.cancel().catch(()=>{}); return null; }
   chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks,length).toString('utf8')); } catch { return null; }
 } finally { reader.releaseLock(); }
}

/** Server-only capability; quota reservation must be durable before use outside QA. */
export function createNativeTranscription({key,model,companyIds,reserve,fetcher=globalThis.fetch,timeoutMs=25000}={}) {
 if(typeof key!=='string'||!key.trim()||/[\r\n]/.test(key)
  ||!['gpt-transcribe','gpt-4o-mini-transcribe'].includes(model)
  ||!Array.isArray(companyIds)||!companyIds.length||companyIds.length>100||!companyIds.every(validId)
  ||typeof reserve!=='function'||typeof fetcher!=='function'
  ||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>25000) throw TypeError('Dedicated transcription configuration and budget required');
 const allowed = new Set(companyIds);
 let activeUploads = 0;
 return async function transcribe({req,token,execute}) {
  const requestCompany=req.headers['x-nextos-company'];
  if(!validId(requestCompany)) return error(400,'INVALID_NATIVE_SCOPE');
  const scope=await execute({token,transcriptionPermission:'preflight',body:{operation:'native_transcription_permission',empresaId:requestCompany}});
  if(!scope.ok) return scope;
  if(!allowed.has(requestCompany)) return error(503,'OPENAI_NOT_CONFIGURED');
  if (activeUploads>=2) return error(429,'OPENAI_RATE_LIMIT_EXCEEDED');
  const declared = req.headers['content-length'];
  if (declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>maximumMultipart)) return error(413,'INVALID_AUDIO');
  activeUploads++;
  try {
   const chunks=[];
   let length=0;
   const uploadTimeout=setTimeout(()=>req.destroy(),15000);
   try {
    for await(const chunk of req.iterator({destroyOnReturn:false})) {
     length+=chunk.length;
     if(length>maximumMultipart) return error(413,'INVALID_AUDIO');
     chunks.push(chunk);
    }
   } finally { clearTimeout(uploadTimeout); }
   let form;
   try {
    form=await new Request('https://transcription.invalid/',{
     method:'POST', headers:{'Content-Type':req.headers['content-type']}, body:Buffer.concat(chunks,length),
    }).formData();
   } catch { return error(400,'INVALID_AUDIO'); }
   const entries=[...form.keys()], companyId=form.get('empresaId'), audio=form.get('audio');
   if(entries.length!==2||new Set(entries).size!==2||!validId(companyId)||!(audio instanceof File))
    return error(400,'INVALID_AUDIO');
   if(companyId!==requestCompany) return error(403,'FORBIDDEN');
   const type=audio.type.split(';')[0].trim().toLowerCase(), ext=audioExtensions.get(type);
   if(!ext||!audio.size||audio.size>maximumAudio) return error(400,'INVALID_AUDIO');
   // Refuse a request revoked while the audio was being uploaded.
   const finalScope=await execute({token,transcriptionPermission:'ready',body:{operation:'native_transcription_permission',empresaId:requestCompany}});
   if(!finalScope.ok) return finalScope;
   if(await reserve({companyId:requestCompany})!==true) return error(429,'OPENAI_RATE_LIMIT_EXCEEDED');
   const body=new FormData();
   body.set('file',audio.slice(0,audio.size,type),'audio.'+ext);
   body.set('model',model);
   const signal=AbortSignal.timeout(timeoutMs);
   try {
    const response=await fetcher('https://api.openai.com/v1/audio/transcriptions',{
     method:'POST',headers:{authorization:'Bearer '+key},body,signal,redirect:'error',
    });
    const data=await readProviderJson(response);
    if(!response.ok) {
     const code=String(data?.error?.code||data?.error?.type||'').toLowerCase();
     if(code==='insufficient_quota') return error(429,'OPENAI_INSUFFICIENT_QUOTA');
     if(response.status===429||code==='rate_limit_exceeded') return error(429,'OPENAI_RATE_LIMIT_EXCEEDED');
     if(['model_not_found','model_not_available','permission_denied'].includes(code))
      return error(403,'OPENAI_TRANSCRIPTION_MODEL_UNAVAILABLE');
     return error(503,'OPENAI_TRANSCRIPTION_FAILED');
    }
    if(typeof data?.text!=='string') return error(503,'OPENAI_TRANSCRIPTION_FAILED');
    return Response.json({text:data.text});
   } catch {
    return error(503,signal.aborted?'OPENAI_TIMEOUT':'OPENAI_TRANSCRIPTION_FAILED');
   }
  } finally { activeUploads--; }
 };
}
