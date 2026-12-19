import {useEffect,useState} from "react";
import {invokeNextOSBackendFunction} from "@/services/base44/function-gateway";
export function NativeThreeStageChecklist({task,onSaved}){
 const [record,setRecord]=useState(task),[revision,setRevision]=useState(task.native_revision ?? null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{let active=true;setRecord(task);setRevision(task.native_revision??null);
  invokeNextOSBackendFunction("nextosAuthorizedData",{operation:"get_record",resource:"Tarefa",id:task.id})
   .then(r=>{const row=r?.record||r?.data?.record;if(active&&row){setRecord(row);setRevision(row.native_revision??null)}})
   .catch(()=>{if(active)setError("Não foi possível confirmar a revisão no servidor.")});
  return()=>{active=false};
 },[task.id]);
 let checklist;try{checklist=JSON.parse(record?.checklist||"{}")}catch{checklist={}}
 if(checklist.schema!=="nextos-stage-checklist-v1")return <p>Checklist indisponível.</p>;
 const change=async(item,done)=>{
  if(!Number.isSafeInteger(Number(revision))||revision===null){setError("Revisão não disponível. Reabra a tarefa.");return}
  setBusy(true);setError("");
  try{
   const response=await invokeNextOSBackendFunction("nextosAuthorizedData",{
    operation:"update_three_stage_check",taskId:task.id,itemId:item.id,done,expectedRevision:Number(revision)
   });
   if(!response?.task||!Number.isSafeInteger(response.revision))throw Error("Gravação não confirmada");
   setRecord(response.task);setRevision(response.revision);onSaved?.(response.task);
  }catch(e){setError(e?.message||"Não foi possível confirmar. Reabra a tarefa antes de tentar novamente.")}
  finally{setBusy(false)}
 };
 return <fieldset disabled={busy} className="space-y-2">
  <legend className="text-sm font-semibold">Checklist da etapa</legend>
  {checklist.items?.map(item=><label key={item.id} className="flex gap-2 items-center">
   <input type="checkbox" checked={item.done===true} onChange={e=>void change(item,e.target.checked)}/>{item.label}
  </label>)}
  {error&&<p role="alert" className="text-amber-400 text-xs">{error}</p>}
 </fieldset>;
}
