# Next OS P0 — verificação na VPS, 16/12/2026

**Decisão: NÃO PUBLICAR.** A validação abaixo foi feita depois da migração da aplicação para o contêiner dedicado. Não substitui homologação com usuários, clientes e integrações reais.

## Verificação executada

- Referência de recuperação `48604186` preservada. O runtime efetivo continua na revisão `4ded000`, no contêiner `nextos-private-app`, com PostgreSQL privado.
- Uma instância temporária da mesma imagem do Traefik, restrita ao loopback, fez TLS com o certificado de `nextflowss.com`. O upstream foi a aplicação real em HTTPS privado, com SNI e verificação de certificado ativos. Certificado e chave conferidos, sem imprimir valores. Resultado: `VPS_PRIVATE_TRAEFIK_TLS_CHAIN_AND_CLEANUP_OK`.
- Resultado HTTP observado no transporte privado: `/health/live` 200, `/entrar` 200, `/os/` 200, `/portal` 200 e `/auth/providers` 200. `/health/ready` 503; `/` e `/next-os` 404. Resposta de rota não prova login, autorização, sessão ou paridade funcional.
- No DNS público, o domínio ainda não aponta para esta VPS. O HTTPS público não completou o handshake. O Traefik público tem um resolvedor HTTP-01, mas não havia certificado de `nextflowss.com` no armazenamento desse resolvedor. O certificado privado é válido até 16/03/2027. Sua renovação pública não foi homologada; não houve alteração de DNS, proxy público nem reinício de outros serviços.
- DDL de seleção de versões de PDF do commit [91e948b](https://github.com/nextflowss/next-os/commit/91e948b21c9e6822dd5c6d767a4435e717bf3d19) executado em PostgreSQL 16.16 na VPS, em contêiner descartável sem rede e sem dados reais. Arquivos SQL conferidos por blob Git. Dois PDFs por escopo, bloqueio de vínculo de outra empresa, expiração, revogação e SELECT sem escrita pelo papel do app validados. Resultado: `PG16_PORTAL_VERSIONS_DDL_ISOLATED_OK`. Não houve publicação de PDFs nem alteração do banco real.
- Pré-verificação manual de acesso ao Calendar, sem processamento de eventos, em [7a28b47](https://github.com/nextflowss/next-os/commit/7a28b47cb09423de75b9b837a508a868a7e20511). Dezenove testes locais passaram. Nenhuma chamada real ao Google; timers não ativados.

## Critérios ainda não atendidos

1. **Acesso de equipe:** identidade, vínculo original e função principal da plataforma precisam ter uma representação nativa e autorização efetiva. Validar primeiro acesso, login, recuperação, sessão e isolamento com contas autorizadas. Não habilitar a emissão geral de convites apenas por concluir a preparação.
2. **Portal:** conciliar os PDFs Cliente com a versão efetivamente aprovada e com o link nativo ativo. Arquivos Produção continuam privados. Hash de arquivo comprova integridade, não aprovação. Validar navegador e preservar links compatíveis antes de habilitar versões.
3. **Integrações:** Calendar precisa de destino secundário autorizado e consentimento separado. Validar Drive, WhatsApp, Meta, OpenAI e Push em ambiente real antes de ativar seus agendadores, sem executar filas reais durante testes.
4. **Paridade pública:** `/next-os` ainda depende do contrato Base44 para checkout comercial, status e ativação Stripe. Uma página estática não preserva o fluxo de compra. Implantar e homologar a operação nativa, preservar a rota institucional e os links do portal antes de apontar o domínio.
5. **HTTPS público:** quando as rotas e operações atingirem os critérios, revisar a janela para mudança do proxy compartilhado e a reversão, emitir ou instalar certificado, verificar renovação no resolvedor e só então concluir o corte. Não substituir validação privada por exposição antecipada.

## Reversão e preservação

O Traefik e o PostgreSQL temporários foram removidos após os testes. Não houve alteração no contêiner permanente, banco operacional, DNS, roteamento público, usuários ou permissões reais. A reversão do aplicativo permanece documentada em `PRIVATE-APP-CONTAINER-2026-12-16.md`.

## Conferências adicionais

- Consulta somente leitura com os papéis do aplicativo no banco real: primeiro acesso desligado; 0 identidades habilitadas, 0 vínculos habilitados, 0 links nativos elegíveis e 0 vínculos de PDF Cliente aprovados no portal nativo. Isso não é uma contagem de usuários ou links do Base44.
- O commit de revisão [5223ffe](https://github.com/nextflowss/next-os/commit/5223ffe11eff65eeb91ac3ace1f64d9e17383914) preserva a diferença entre admin da empresa e administrador principal, sem autorizar acesso. Seus 18 testes Node passaram. Na VPS, PostgreSQL 16 descartável aceitou o DDL, negou privilégios de leitura e escrita aos papéis testados, impediu duplicidade do principal e papel incompatível, e desfez a transação de teste. Resultado: `PG16_PLATFORM_HOLD_DDL_ACL_AND_ROLLBACK_OK`. Nenhum papel, vínculo, convite ou login real foi alterado ou ativado.
