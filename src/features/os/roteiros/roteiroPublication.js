import { base44 } from "@/api/base44Client";
const prefix = "nextos:roteiro-publicacao:";

function data(response) {
  const value = response?.data ?? response;
  if (value?.error || value?.ok === false) {
    throw Object.assign(new Error(value.error || "Não foi possível registrar a publicação."), {code:value.code});
  }
  return value;
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
}
export function lastRoteiroPublicationJob(conversaId) {
  try { return localStorage.getItem(prefix + conversaId) || ""; } catch { return ""; }
}
function rememberJob(conversaId,jobId) {
  try { localStorage.setItem(prefix + conversaId,jobId); } catch { /* storage unavailable */ }
}
export async function readRoteiroPublication(jobId) {
  if (!jobId) return null;
  return data(await base44.functions.invoke("queueRoteiroPublication",{action:"status",jobId}));
}
export async function queueRoteiroPublication({conversaId,clienteId,cicloId,geracaoId,videos,marker,clientName,buildPdf}) {
  const jobKey = await sha256(JSON.stringify({conversaId,geracaoId,videos}));
  const [client,production] = await Promise.all([
    buildPdf("cliente"),buildPdf("producao"),
  ]);
  if (!client?.blob || !production?.blob) throw new Error("Não foi possível gerar as duas versões do PDF.");
  const [first,second] = await Promise.all([client,production].map(async doc => {
    const file = new File([doc.blob],doc.fileName,{type:"application/pdf"});
    const result = await base44.integrations.Core.UploadPrivateFile({file});
    const url = String(result?.file_uri || result?.data?.file_uri || "").trim();
    if (!url) throw new Error("O armazenamento temporário não confirmou um dos PDFs.");
    return url;
  }));
  const response = data(await base44.functions.invoke("queueRoteiroPublication",{
    action:"enqueue",conversaId,clienteId,cicloId,geracaoId,videos,marker,clientName,
    jobKey,clientSource:first,productionSource:second,
  }));
  if (!response.queued || !response.jobId) throw new Error("A publicação não foi registrada no servidor.");
  rememberJob(conversaId,response.jobId);
  return response;
}
