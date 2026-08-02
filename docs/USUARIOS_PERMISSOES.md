# Usuarios e permissoes do Next OS

## Limite de autorizacao

`UsuarioAcesso` e o perfil efetivo do Next OS. A identidade nativa `User` da Base44 continua sendo a origem da sessao e do papel administrativo nativo. Toda Function protegida resolve as duas identidades pelo `user_id` e pelo e-mail normalizado e falha fechada em caso de duplicidade, divergencia, suspensao, revogacao ou erro de consulta.

O bootstrap existe somente para um `User` nativo autenticado com papel `admin`, reconsulta antes e depois da criacao e nao e um mecanismo geral de convite. O primeiro acesso deve ser homologado com uma unica conta administrativa nativa; duplicidades em `UsuarioAcesso` precisam ser corrigidas no ambiente antes da liberacao.

## Convites e remocao nativa

- O convite usa `auth.inviteUser` em `manageNextOSAccess` e exige simultaneamente admin efetivo do Next OS e admin nativo Base44.
- O SDK atualmente usado nao comprova uma operacao segura de reenvio; por isso a interface nao promete reenvio.
- A remocao nativa usa `asServiceRole.entities.User.delete`, exige revogacao previa no Next OS, confirmacao exata `REMOVER email`, protecao contra auto-remocao e protecao do ultimo admin nativo.
- Suspender ou revogar o Next OS nao rebaixa automaticamente o papel nativo Base44. A interface sinaliza essa diferenca.

## Login Google

A aplicacao chama `auth.redirectToLogin`; ela nao escolhe nem comprova o provedor exibido pela Base44. Por isso o botao e neutro: **Entrar no Next OS**.

Para ativar Google no ambiente, um administrador deve, no Dashboard Base44:

1. habilitar o provedor Google para o app correto;
2. cadastrar as origens e URLs de retorno exatas de homologacao e producao;
3. validar a tela de consentimento e as credenciais OAuth sem versionar Secrets;
4. testar login, logout, convite aceito e usuario nao autorizado com contas de teste;
5. manter o texto neutro se outros provedores continuarem habilitados.

Nenhuma dessas configuracoes foi alterada por esta entrega.

## Captura publica do quiz

A criacao generica de `Cliente` por RLS publica foi fechada. O quiz usa a Function publica `capturePublicLead`, que aceita somente nome, e-mail, telefone, Instagram, site, investimento em marketing e faixa de faturamento. Status, origem e demais campos internos sao fixados no backend. O evento de auditoria nao grava PII.

## Versoes do SDK

- Frontend declarado e lockfile: `@base44/sdk` `0.8.41` (faixa `^0.8.41`).
- Base44 Functions: import fixo `npm:@base44/sdk@0.8.25`.
- O `node_modules` local encontrado estava em `0.8.40`; ele nao foi alterado porque esta tarefa proibe instalar dependencias.

As APIs usadas pelas Functions (`auth.inviteUser` e CRUD service-role de `User`) foram conferidas na versao fixada `0.8.25`. Antes da homologacao, o responsavel deve reinstalar as dependencias a partir do lockfile em ambiente autorizado e repetir typecheck, lint, testes e build.

## Homologacao manual obrigatoria

- publicar primeiro schemas/RLS e Functions em ambiente de homologacao, nunca diretamente em producao;
- testar admin, producao, comercial, leitura, convidado, suspenso e revogado com contas separadas;
- confirmar que revogacao bloqueia a proxima navegacao e todas as Functions imediatamente;
- validar convite idempotente, protecao do ultimo admin e remocao nativa reforcada;
- confirmar que Producao cria ciclo a partir da referencia operacional de contrato sem receber valores financeiros;
- enviar um quiz anonimo e verificar que campos internos nao podem ser escolhidos pelo navegador;
- confirmar que a Central IA nunca executa cancelamento, arquivamento, exclusao ou purge antes do clique humano.
