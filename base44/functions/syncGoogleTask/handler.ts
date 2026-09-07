import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { GoogleWorkspaceError, getCompanyGoogleAccess, googleApiJson, googleText } from "../../shared/google-workspace.ts";

class TaskSyncError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

function dueDate(value: unknown) {
  const date = googleText(value, 20).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00.000Z` : undefined;
}

export async function handleRequest(request: Request, deps: { fetchImpl?: typeof fetch; envGet?: (name: string) => string | undefined } = {}) {
  const base44 = createClientFromRequest(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new TaskSyncError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await request.json().catch(() => ({}));
    const taskId = googleText(body?.taskId, 120);
    if (!taskId) throw new TaskSyncError(400, "Tarefa não informada.", "TASK_REQUIRED");

    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { allowBootstrap: true, touchLastAccess: false });
    if (!access.allowed || !access.rawProfile || !canPerform(access.rawProfile, "read", "Tarefa")) throw new TaskSyncError(403, "Acesso negado.", "FORBIDDEN");
    const empresaId = googleText(access.rawProfile.empresa_id, 120);
    const task = await entities.Tarefa.get(taskId).catch(() => null);
    if (!task || googleText(task.empresa_id, 120) !== empresaId) throw new TaskSyncError(404, "Tarefa não encontrada.", "TASK_NOT_FOUND");

    let googleAccess;
    try {
      googleAccess = await getCompanyGoogleAccess({ entities, empresaId, envGet: deps.envGet, fetchImpl: deps.fetchImpl, requireService: "tasks" });
    } catch (error) {
      if (error instanceof GoogleWorkspaceError) throw new TaskSyncError(error.status, error.message, error.code);
      throw error;
    }
    const { accessToken, connection } = googleAccess;
    const fetchImpl = deps.fetchImpl || fetch;
    const listId = googleText(connection.tasklist_id, 500);
    if (!listId) throw new TaskSyncError(409, "Selecione uma lista do Google Tasks nas configurações.", "GOOGLE_TASKLIST_REQUIRED");
    const currentGoogleId = googleText(task.google_task_id, 500);
    const currentListId = googleText(task.google_task_list_id, 500);

    if (task.arquivado === true || task.status === "cancelada") {
      if (currentGoogleId && currentListId) {
        try {
          await googleApiJson(fetchImpl, `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(currentListId)}/tasks/${encodeURIComponent(currentGoogleId)}`, accessToken, { method: "DELETE" });
        } catch (error) {
          if (!(error instanceof GoogleWorkspaceError) || error.status !== 404) throw error;
        }
      }
      await entities.Tarefa.update(task.id, { google_task_id: "", google_task_list_id: "", google_task_synced_at: new Date().toISOString() });
      return Response.json({ ok: true, action: currentGoogleId ? "deleted" : "noop", taskId });
    }

    const payload = {
      title: googleText(task.titulo, 1024) || "Tarefa Next OS",
      notes: [googleText(task.descricao, 3000), `Next OS · ${googleText(task.tipo, 100) || "tarefa"}`].filter(Boolean).join("\n\n"),
      status: task.status === "concluida" || task.concluida === true ? "completed" : "needsAction",
      ...(task.status === "concluida" || task.concluida === true ? { completed: new Date().toISOString() } : {}),
      ...(dueDate(task.prazo) ? { due: dueDate(task.prazo) } : {}),
    };

    let saved;
    let action = "created";
    if (currentGoogleId && currentListId === listId) {
      try {
        saved = await googleApiJson(fetchImpl, `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(currentGoogleId)}`, accessToken, { method: "PATCH", body: JSON.stringify(payload) });
        action = "updated";
      } catch (error) {
        if (!(error instanceof GoogleWorkspaceError) || error.status !== 404) throw error;
      }
    }
    if (!saved) {
      saved = await googleApiJson(fetchImpl, `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks`, accessToken, { method: "POST", body: JSON.stringify(payload) });
      action = "created";
    }
    const googleTaskId = googleText(saved?.id, 500);
    if (!googleTaskId) throw new TaskSyncError(502, "O Google Tasks não confirmou a tarefa.", "GOOGLE_TASK_ID_MISSING");
    const syncedAt = new Date().toISOString();
    await entities.Tarefa.update(task.id, { google_task_id: googleTaskId, google_task_list_id: listId, google_task_synced_at: syncedAt });
    return Response.json({ ok: true, action, taskId, googleTaskId, syncedAt });
  } catch (caught) {
    const error = caught instanceof TaskSyncError ? caught : caught instanceof GoogleWorkspaceError ? new TaskSyncError(caught.status, caught.message, caught.code) : new TaskSyncError(500, "Não foi possível sincronizar a tarefa com o Google Tasks.", "GOOGLE_TASK_SYNC_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
