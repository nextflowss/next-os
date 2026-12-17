# Fundação de autoridade principal da plataforma (não instalada)

Base de revisão: `0cf32de`. No legado, gerenciar a plataforma exigia papel
administrativo na empresa de plataforma mais o papel nativo de administrador
principal. A associação de empresa e o e-mail não substituem esse segundo
requisito. Nenhum usuário, ACL, OAuth, rotina de vendas ou fonte Base44 é alterado.

A migração candidata cria uma concessão nominativa separada, com aprovação
privada, empresa, identidade e subject Google já vinculados pelo processo
autorizado. Há no máximo uma concessão não revogada. Nada é semeado. O SELECT
de contexto revalida concessão, vínculo, empresa/perfil, sessão ativa e
versão das credenciais. Uma sessão comum, inclusive senha ou Google sem
prova privilegiada, não recebe autoridade. A prova de Google vale até 15
minutos e é removida com a sessão. A revogação deve ser definitiva no
processo operacional: não limpar `revoked_at`; uma futura concessão requer
nova análise. Não permitir a emissão por conexão geral ou web pública.

Só um futuro callback OIDC revisado poderá chamar o emissor SQL, depois de
validar assinatura, issuer, audience, nonce, PKCE e state do navegador, com
papel próprio de EXECUTE. Não confundir a declaração booleana do SQL, que
confia no chamador, com a comprovação upstream. O adaptador de leitura recebe
uma sessão do servidor e envia exclusivamente seu hash e a empresa exata à
função. Nenhuma rota, permissão, role, fallback ou operação empresarial é
ligada. Se o início específico da autenticação principal falhar, a futura
implementação deve negar essa tentativa, e não rebaixar para admin comum.

Antes de qualquer instalação: revisar ownership e permissões efetivas,
incluindo default grants e ausência de ACLs em papéis da aplicação; homologar
em PG16 descartável; depois revisar segregação do callback e autorizar
nominalmente quaisquer grants/roteamento. O predicado é só de leitura;
criação/suspensão/alteração de empresas requer lógica e auditoria específicas
na mesma transação, revogação verificada e controles próprios. Não publicar
nem usar esta fundação para ativar um titular. Descartar o patch reverte
integralmente a preparação, sem efeito sobre o aplicativo.

Testes:
- Node 24: `node --test migration/vps-auth-pilot/native-platform-principal.test.mjs`.
- Fixture isolada `native-platform-principal.qa.sql`. Preparar uma instância
  **descartável e vazia** PG16, banco `nextos_migration_principal_qa`, aplicar
  nessa ordem `schema.sql`, `staff-federated-schema.sql`,
  `native-social-schema.sql`, criar o schema de teste `nextos_native`,
  aplicar `native-operational-schema.sql` e `native-platform-principal.sql`,
  então executar a fixture via psql. Ela exige nome/versão/tabelas vazias e
  reverte todas as linhas. Não usar a VPS nem bases existentes. A fixture
  testa fronteiras SQL, não o Google real. Sem PostgreSQL disponível neste
  computador na hora desta revisão.
