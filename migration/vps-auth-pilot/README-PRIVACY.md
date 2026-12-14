# LGPD e autenticação administrativa independente — candidato isolado

Decisão do proprietário 14/12/2026: LGPD forte desde a concepção; login administrativo sem PIN, via e-mail/senha cadastrada, Google, Microsoft ou Apple. Preservar o PIN e contratos legados do portal até migração homologada. Base 83d1a76c52331a56d52eb098630f32460925de2c. Sem alterar main, servidor, DNS, credenciais ou dados reais.

## Controles no código
- staff-federated*: vínculo explícito por provedor, emissor e subject; contas e papéis não são criados pelo e-mail informado pelo provedor. Callback OIDC ainda deve ser implementado e validado.
- privacy-audit*: lista fechada de eventos, sem payload livre, senha, PIN, e-mail, CPF, token ou código OAuth. Referências internas pseudonimizadas por HMAC com chave dedicada. Pseudonimização não significa anonimização.
- Decorador de sessões: negar entrega da sessão se o registro de auditoria falhar e tentar revogá-la; não conceder acesso sem auditoria. Falha de revogação não pode devolver token. O decorador ainda não está ligado ao servidor; testar atomicidade e persistência reais.
- privacy-schema.sql: estrutura de auditoria segregada, com orientação de privilégios mínimos e retenção revisável por contagem; nenhum DELETE automático e preservação de retenção legal.

## Gates obrigatórios antes de produção
1. OAuth/OIDC real: validar assinatura, emissor, audience, nonce, state e PKCE quando suportado; pedir somente escopos necessários; não persistir tokens de provedores de login sem finalidade; MFA para contas privilegiadas, recuperação e provisionamento seguros.
2. PostgreSQL real, roles distintas com INSERT restrito e auditor somente leitura, transação de sessão/auditoria ou revogação comprovada, RLS e testes multiempresa, rotação de chaves, backups cifrados e restauração.
3. Logs de proxy, API e integrações também minimizados; ocultar query strings com links de portal, headers, tokens e dados pessoais. Testar que relatórios e IA não recebam dados além da finalidade autorizada.
4. Inventário de dados e bases legais por finalidade, responsabilidades controlador/operador, registro de operações, contratos com fornecedores e avaliação de transferências internacionais. Atualizar aviso de privacidade e fluxo de direitos do titular com verificação de identidade; não apagar evidência contratual/fiscal sem análise de retenção.
5. Resposta a incidentes: identificar, conter, preservar evidência, avaliar risco, notificar responsável e, quando aplicável, ANPD e titulares conforme Resolução CD/ANPD 15/2024; preservar registros de incidentes separadamente.
6. Homologar com dados sintéticos, confirmar HTTPS e autorização, validar 503 e rotas de homologação sem reduzir proteção do Cloudflare. Não declarar conformidade jurídica integral apenas com os testes.

## Evidências e reversão
node --test privacy-audit.test.mjs (Node 22.16.0, 5/5 aprovados, armazenamento simulado).
Git blobs dos arquivos validados: b4a34fbe3801392e2774b01e118167fe78f0bd84, 22b82603e029175fac8eb6317b9cedb6eea3f37a, c9448391629802cf8e877f3a350d9291cb6aae3d.
Sem execução de SQL real nesta etapa, sem build/lint completo ou teste OAuth real. Baseline anterior do portal aprovada em CI; regressão deste candidato ainda não conferida. Reversão: descartar branch isolada; nenhum banco alterado.
NO-GO para produção até concluir todos os gates.
