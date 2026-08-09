# Prompt — Instagram Portfolio SaaS / Next OS

Atue como arquiteto sênior de integrações Meta/Instagram, engenheiro backend Base44 e especialista em UX SaaS.

## Objetivo
Transformar o módulo Portfólio/Instagram do Next OS em uma integração confiável e reutilizável por clientes SaaS, sem armazenar senha do Instagram, usando OAuth oficial da Meta.

## Requisitos obrigatórios
1. Posts próprios da conta profissional devem sincronizar mídia, permalink, legenda, data, likes, comments, views, reach, saved, shares e total_interactions quando a API disponibilizar.
2. Views e Reach são métricas críticas. Para posts próprios, a sincronização não pode ser apresentada como sucesso confiável se ambas estiverem indisponíveis. Deve retornar diagnóstico explícito de permissão/vínculo/token.
3. Não transformar erro de API em zero. Use disponibilidade separada de valor numérico.
4. Preferir Facebook Login/Page-linked Instagram Professional quando necessário para Insights, usando Page Access Token/IG User ID corretos.
5. Não fazer uma chamada HTTP por métrica. Consultar métricas suportadas em lote por mídia e aplicar timeout por request.
6. Detectar automaticamente mídia própria e candidatos de colaboração/tag quando expostos pela API. Manter cadastro manual por permalink como fallback para collabs não expostas pela Meta.
7. Nunca classificar métricas privadas de mídia pertencente a outra conta como Instagram Insights da Next. Marcar origem como pública/validada/manual.
8. No site público, todas as mídias dentro de um case devem ser exibidas em 9:16, incluindo múltiplas mídias. A Home/destaque principal não deve ser alterada por essa regra.
9. Cada case deve renderizar todas as mídias visíveis vinculadas, em ordem_exibicao, não apenas a primeira.
10. A UI administrativa deve mostrar status de sincronização, fonte OAuth usada, última sincronização e erro acionável quando houver.

## Arquitetura SaaS de conexão
- Não pedir nem armazenar usuário/senha do Instagram no Next OS.
- Usar OAuth oficial: botão “Conectar Instagram” abre a autenticação Meta/Instagram; o usuário digita suas credenciais somente na tela da Meta.
- Após OAuth, validar conta profissional, Página vinculada quando necessária e permissões de Insights.
- Estados da UI: Desconectado → Conectando → Conectado/Validado → Sincronizando → Sincronizado ou Erro acionável.
- Disponibilizar “Desconectar Instagram”/logout da integração, revogando/desassociando a conexão OAuth do tenant quando a infraestrutura do conector permitir.
- Em SaaS multi-tenant, cada tenant/cliente deve possuir sua própria conexão OAuth; nunca compartilhar o token da Next com todos os clientes.

## Critérios de aceite
- Build, typecheck, lint e testes passam.
- Deploy real confirmado para site e Function usada pelo gateway.
- Bundle servido em produção corresponde ao build publicado.
- Ao sincronizar @nextflowss, os registros recebem sincronizado_em novo e connection.mode coerente com a conexão usada.
- Se Views/Reach vierem da Meta, aparecem no admin e no case.
- Se a Meta negar Views/Reach, a UI mostra erro de autorização/vínculo real e não mostra 0 como dado válido.
- Case “Maranhão visto do alto” exibe suas 3 mídias visíveis em 9:16.
