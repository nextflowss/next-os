// A scheduling checklist is not evidence that the appointment happened.
// Kept pure so frontend regression tests can exercise the same backend rule.
export function agendaPatchFromTask(task: Record<string, any>, event: Record<string, any>, today: string) {
  if (event?.arquivado === true) return {};
  const current = String(event?.status || "agendado");
  const status = String(task?.status || (task?.concluida === true ? "concluida" : "pendente"));
  const scheduling = ["gravacao", "publicacao"].includes(String(task?.tipo || ""))
    && /agendar|programar|agendamento|data\/hora|lista de takes/i.test(String(task?.titulo || ""));
  let next = current;
  if (status === "cancelada") next = "cancelado";
  else if (!scheduling) {
    if (["em_andamento", "concluida"].includes(status) && current !== "cancelado") {
      // Iniciar a tarefa operacional confirma que o compromisso de hoje/passado
      // efetivamente começou; concluir confirma sua realização. Um evento futuro
      // continua agendado até a data chegar.
      next = String(event?.data || "") > today ? "agendado" : "realizado";
    } else if (["pendente", "bloqueada", "revisao"].includes(status) && current === "realizado") {
      next = "agendado";
    }
  }
  const patch: Record<string, string> = {};
  if (next !== current) patch.status = next;
  const responsibleId = String(task?.responsavel_id || "").trim();
  if (responsibleId && responsibleId !== String(event?.responsavel_id || "")) patch.responsavel_id = responsibleId;
  return patch;
}
