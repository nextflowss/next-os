import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

const SUBFOLDERS = [
  "01 - Propostas",
  "02 - Roteiros",
  "03 - Logotipos e Identidade Visual",
  "04 - Imagens e Referências",
  "05 - Vídeos Brutos",
  "06 - Takes para Edição",
  "07 - Arquivos Finais",
];

const SUBFOLDER_KEYS = [
  "drivePropostasFolderId",
  "driveRoteirosFolderId",
  "driveLogotiposFolderId",
  "driveImagensFolderId",
  "driveVideosBrutosFolderId",
  "driveTakesFolderId",
  "driveArquivosFinaisFolderId",
];

// Funções Base44 são autocontidas; este adaptador mantém a escrita service-role
// de Cliente atrás da mesma fronteira de serviço usada pelos demais chamadores.
function createClienteService(clienteEntity) {
  return {
    update(id, payload) {
      return clienteEntity.update(id, payload);
    },
  };
}

async function createFolder(name, parentId, accessToken) {
  const res = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: [parentId],
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(`Erro ao criar pasta "${name}": ${err?.error?.message || res.status}`);
  }
  return res.json();
}

async function shareFolder(folderId, email, accessToken) {
  await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ type: "user", role: "writer", emailAddress: email }),
  });
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const clienteService = createClienteService(base44.asServiceRole.entities.Cliente);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: "Não autorizado" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    // Aceita tanto chamada direta do frontend ({ clienteId }) quanto da automação ({ event.entity_id })
    const clienteId = body.clienteId || body.event?.entity_id;
    if (!clienteId) return Response.json({ error: "clienteId é obrigatório" }, { status: 400 });

    // Busca o cliente
    const cliente = await base44.asServiceRole.entities.Cliente.get(clienteId);
    if (!cliente) return Response.json({ error: "Cliente não encontrado" }, { status: 404 });

    // Evita criação duplicada
    if (cliente.driveFolderId) {
      return Response.json({
        ok: true,
        alreadyExists: true,
        driveFolderId: cliente.driveFolderId,
        driveFolderUrl: cliente.driveFolderUrl,
      });
    }

    // Obtém token do Google Drive
    const { accessToken } = await base44.asServiceRole.connectors.getConnection("googledrive");

    const parentFolderId = Deno.env.get("GOOGLE_DRIVE_PARENT_FOLDER_ID");
    if (!parentFolderId) {
      return Response.json({ error: "GOOGLE_DRIVE_PARENT_FOLDER_ID não configurado. Adicione o ID da pasta raiz nas secrets." }, { status: 503 });
    }

    // Nome da pasta do cliente
    const nomeCliente = cliente.nome_fantasia || cliente.razao_social || cliente.nome;
    const folderName = `Cliente - ${nomeCliente}`;

    // Cria pasta do cliente
    const clienteFolder = await createFolder(folderName, parentFolderId, accessToken);
    const clienteFolderId = clienteFolder.id;
    const clienteFolderUrl = `https://drive.google.com/drive/folders/${clienteFolderId}`;

    // Cria subpastas
    const subfolderIds = {};
    for (let i = 0; i < SUBFOLDERS.length; i++) {
      const sub = await createFolder(SUBFOLDERS[i], clienteFolderId, accessToken);
      subfolderIds[SUBFOLDER_KEYS[i]] = sub.id;
    }

    // Compartilha com equipe (se configurado)
    const teamEmailsRaw = Deno.env.get("GOOGLE_DRIVE_TEAM_EMAILS") || "";
    const teamEmails = teamEmailsRaw.split(",").map((e) => e.trim()).filter(Boolean);
    for (const email of teamEmails) {
      await shareFolder(clienteFolderId, email, accessToken).catch(() => {});
    }

    // Salva no cadastro do cliente
    const updateData = {
      driveFolderId: clienteFolderId,
      driveFolderUrl: clienteFolderUrl,
      driveFolderCreatedAt: new Date().toISOString(),
      ...subfolderIds,
    };
    await clienteService.update(clienteId, updateData);

    return Response.json({ ok: true, driveFolderId: clienteFolderId, driveFolderUrl: clienteFolderUrl });
  } catch (error) {
    return Response.json({ error: error.message || "Erro interno" }, { status: 500 });
  }
});
