# Corte direto — nextflowss.com

Decisão do proprietário de 14/12/2026: separar migração Next OS de desenvolvimento do EVIDA-7. Não exigir subdomínio público de homologação. Destino único: VPS própria e domínio existente nextflowss.com.

## Ordem de execução do corte
1. Inventariar DNS e proxy atuais, registrar configuração anterior, preservar MX/TXT/DKIM/SPF/DMARC e outras aplicações. Confirmar endereço real da VPS e autoridade DNS. Não presumir IP nem alterar nameservers.
2. Preparar a aplicação no servidor: frontend completo, backend independente, PostgreSQL persistente e reconciliação do backup real. Sem dados fictícios em produção. Instalar somente após avaliação de conflitos com outros serviços.
3. Validar no próprio hostname antes da mudança pública, usando resolução local/privada ou curl --resolve com TLS válido e sem alterar DNS. Certificado obtido para nextflowss.com pelo mecanismo DNS-01 ou configuração equivalente já autorizada.
4. Preservar /, /next-os, /entrar, /os, /portal e /acompanhar, bem como as rotas realmente utilizadas pelo frontend e integrações. Não apontar o site institucional ao servidor do piloto.
5. Login administrativo sem PIN: e-mail/senha previamente provisionados, Google, Microsoft e Apple. OAuth real exige aplicações e callbacks do domínio, vinculação explícita das identidades, MFA para perfis privilegiados. Não confundir portal cliente legado e equipe.
6. Segurança LGPD: isolamento entre empresas, auditoria minimizada, retenção, TLS, backups cifrados, direitos do titular e teste de regressão. Não copiar chaves/senhas Base44 ou vazar credenciais.
7. Com a aplicação e dados validados no domínio original, atualizar apenas os registros web necessários ou a rota do proxy autorizado. Testar externamente login, portal, site e integrações. Se falhar, restaurar a configuração anterior ou a versão funcional na VPS.

## Evidência deste candidato
- staff-http.mjs, staff-runtime.mjs, staff-limiter-schema.sql e staff-runtime.test.mjs: integração HTTPS de autenticação e auditoria em laboratório.
- Node 22.16.0: 14/14 testes locais (privacy, federation e runtime), com certificado temporário e armazenamento simulado. Não comprova PostgreSQL real, OAuth externo ou acesso na VPS.
- O domínio não foi apontado por este commit. Não utilizar o instalador antigo do portal como substituto do aplicativo completo.
- Bloqueio operacional: ferramentas do chat não permitem escrever no DNS ou no terminal administrativo do servidor; executar por canal administrativo autorizado, sem entregar segredos à conversa. Não esperar uma nova versão do EVIDA-7 para iniciar o trabalho de hospedagem.
