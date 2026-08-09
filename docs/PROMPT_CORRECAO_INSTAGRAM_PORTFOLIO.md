# Prompt — correção definitiva da sincronização Instagram / Portfólio

Corrija a sincronização do Instagram no Next OS para que ela seja confiável para uso comercial em Cases e Portfólio.

## Problema atual
- Publicações próprias são importadas, mas `views` e `reach` aparecem como `0` porque o endpoint de Insights retorna `Application does not have permission for this action`.
- Curtidas e comentários públicos chegam, então o sistema aparenta estar funcionando, mas as métricas de vídeo ficam incorretas.
- O perfil também contém publicações em colaboração, produzidas pela Next e publicadas por outras contas; elas são cases válidos, mas não são mídia owned pelo @nextflowss para fins de Insights privados.

## Implementação obrigatória
1. Usar Facebook Login / Facebook Pages como fonte preferencial quando houver Página vinculada à conta profissional do Instagram.
2. Solicitar e usar `pages_show_list`, `pages_read_engagement`, `instagram_basic` e `instagram_manage_insights`.
3. Resolver a Página via `/me/accounts?fields=name,access_token,tasks,instagram_business_account` e obter o `instagram_business_account.id`.
4. Com Facebook Login, usar `graph.facebook.com` para mídia e Insights. Com Instagram Login, usar `graph.instagram.com` como fallback.
5. Para Reels, consultar `views`, `plays` e `ig_reels_aggregated_all_plays_count`, usando o maior valor válido como visualizações.
6. Continuar consultando `reach`, `likes`, `comments`, `saved`, `shares` e `total_interactions` quando disponíveis.
7. Nunca converter erro de permissão em zero silenciosamente. Persistir os erros por métrica em `metricas_json` e exibir diagnóstico no Next OS.
8. Paginar completamente `/media` para não perder publicações antigas.
9. Preservar toda curadoria humana já feita: case vinculado, formato, visibilidade no site, destaque e ordem.
10. Distinguir `publicação própria` de `colaboração`. Colaborações devem ser aceitas como case, mas métricas públicas/manuais devem ficar explicitamente separadas de Instagram Insights.
11. Não expor access tokens no frontend.
12. O botão `Sincronizar Instagram` deve usar automaticamente a melhor fonte disponível sem exigir que o usuário entenda qual API está sendo usada.

## Critérios de aceite
- Reels próprios exibem visualizações reais quando a Meta disponibiliza a métrica.
- Se a Meta recusar uma métrica, a UI mostra diagnóstico em vez de `0` enganoso.
- O sync informa internamente se usou `facebook_login` ou `instagram_login`.
- Colaborações continuam vinculáveis a Cases e exibíveis no site, com origem das métricas claramente identificada.
- Build, typecheck, lint e testes existentes permanecem passando.
