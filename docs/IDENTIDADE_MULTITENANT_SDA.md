# Next OS - Identidade, acesso e isolamento multi-tenant

## Situacao validada (22/10/2026)
- Autenticacao nativa: Base44 `User`; a conta e identificada pelo `user.id` e e-mail normalizado.
- Autorizacao interna: `UsuarioAcesso`, vinculada a `Empresa`, com papel, modulos e status.
- Cliente externo: `ClientPortalCredential` e PIN/portal independentes do login da equipe; nao misturar os cadastros.
- Plano atual v1: somente um workspace ativo por e-mail. A migracao para multiplas empresas nao pode ser deduzida apenas do e-mail informado na requisicao.
- Superadministracao: `User.role=admin` **e** empresa da plataforma; nao inferir privilegio global apenas por e-mail.
- Incidente: seis perfis ativos do mesmo administrador, criados por bootstrap automatico. Cinco foram arquivados, preservando IDs historicos e lancamentos. Uma unica autorizacao permanece ativa.
- `User` nativo: nenhuma conta foi apagada; contas nativas sem autorizacao do Next OS nao devem ganhar perfil automaticamente no login.

## Invariantes no runtime Base44
1. Login e leitura de dados NUNCA criam `UsuarioAcesso`. A criacao e explicita em onboarding, convite ou provisionamento aprovado.
2. O escopo da empresa e derivado de associacao validada no backend, nao da rota ou do corpo de requisicao sem verificacao.
3. Um e-mail e um `user_id` nao podem apontar para varios perfis utilizaveis ambiguos. Se houver, a autenticacao falha fechada.
4. Registros arquivados nao autorizam acesso nem podem ser reativados pela tela comum.
5. Novas autorizacoes fazem verificacao de unicidade antes e apos criar, com reconciliacao deterministica de chamadas concorrentes. Isso NAO e uma restricao unica atomica do armazenamento.
6. Convites, cadastro de empresa, onboarding do Stripe e reativacoes sao pontos de entrada independentes e exigem revisao de idempotencia.
7. Separar status de acesso de registros historicos: manter referencias a IDs antigos em auditoria financeira, responsaveis e notificacoes.
8. Os perfis de producao, comercial e financeiro so recebem modulos e permissoes autorizados na propria empresa.
9. Contas externas do portal nao entram na listagem `UsuarioAcesso`, nem sao promovidas a `User` interno automaticamente.

## Arquitetura duravel recomendada para uma camada de dados transacional
```
Identity (id PK, email_normalizado UNIQUE, auth_provider_user_id UNIQUE)
Tenant (id PK, plano, status)
Membership (id PK, identity_id FK, tenant_id FK, role, status, archived_at)
MembershipPermission (membership_id FK, module, action, resource)
Invitation (id PK, tenant_id FK, email_normalizado, status, nonce_hash)
PlatformRole (identity_id FK, platform_role)
```

Unicidade **na transacao do banco**:
```sql
CREATE UNIQUE INDEX identities_email_unique
  ON identity (lower(trim(email_normalizado)));

CREATE UNIQUE INDEX membership_identity_tenant_unique
  ON membership (identity_id, tenant_id)
  WHERE archived_at IS NULL;

CREATE UNIQUE INDEX invitation_active_tenant_email_unique
  ON invitation (tenant_id, lower(trim(email_normalizado)))
  WHERE status IN ('pending','invited');
```

O indice da tabela Membership impõe um registro operacional por identidade/empresa; o mesmo usuario pode pertencer a outras empresas, com papel diferente. A sessao escolhe um tenant explicitamente autorizado. O superadministrador da plataforma usa um papel proprio (com auditoria e privilegio minimo), nunca uma autorizacao irrestrita herdada.

## Transicao SDA
- Nao migrar nem substituir Base44 Auth em producao sem plano aprovado e teste autenticado.
- Inventariar primeiro IDs referenciados por `Financeiro.lancado_por_id`, `PecaConteudo.responsavel_id`, `Tarefa`, `CicloMensal`, `Agenda`, `NotificacaoLeitura` e `EventoSistema`.
- Preservar auditoria e historico: arquivamento e preferivel a purge de perfis citados por dados antigos.
- Antes de habilitar suporte multi-membership, revisar `resolveAccessProfile`, todos os handlers autorizados, cache, limites por plano e isolamento de tenant.
- Testar a matriz: admin plataforma; admin empresa A/B; funcionario producao/comercial/financeiro; convidado; usuario nativo sem membership; portal cliente; reativacao/retry e corrida de criacao.
- No Base44 atual, nao foi documentada uma constraint unica composta transacional equivalente ao PostgreSQL. Ate existir um mecanismo atomico, nao prometer risco zero sob concorrencia distribuida.

## Referencias tecnicas verificadas
- OWASP Multi Tenant Security: https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html
- OWASP Authorization: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- PostgreSQL Unique Indexes: https://www.postgresql.org/docs/current/indexes-unique.html
- PostgreSQL Partial Indexes: https://www.postgresql.org/docs/current/indexes-partial.html
- GitHub exemplo de identity + memberships: https://github.com/KeenMate/postgresql-permissions-model
