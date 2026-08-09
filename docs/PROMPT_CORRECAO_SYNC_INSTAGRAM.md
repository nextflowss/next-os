# Prompt — Correção definitiva da sincronização Instagram / Portfólio

Corrigir a sincronização do Instagram no Next OS para que ela seja confiável para uso comercial e de portfólio.

## Problema atual
- Publicações próprias do @nextflowss chegam com curtidas e comentários, mas Views e Alcance aparecem como 0.
- O backend registra `Application does not have permission for this action` ao consultar algumas métricas no Instagram Login.
- Posts em colaboração podem aparecer no grid do Instagram, mas não pertencem ao @nextflowss no objeto de mídia da API e por isso não devem ser tratados como mídia própria.
- O sistema não pode transformar falha de permissão em zero silencioso.

## Solução obrigatória
1. Implementar duas rotas de autenticação para Instagram Insights:
   - Preferencial: Facebook Login / Facebook Pages, usando Página vinculada ao Instagram Professional e permissões `pages_show_list`, `pages_read_engagement`, `instagram_basic`, `instagram_manage_insights`.
   - Fallback: Instagram Login, usando `instagram_business_basic` e `instagram_business_manage_insights`.
2. Para Facebook Login:
   - Obter as Pages gerenciadas pelo usuário.
   - Localizar a Page vinculada ao Instagram Professional @nextflowss.
   - Obter o Instagram Business Account ID e o Page Access Token.
   - Ler mídia e Insights via `graph.facebook.com`.
3. Para Instagram Login:
   - Continuar usando `graph.instagram.com` somente quando a permissão de Insights estiver efetivamente funcional.
4. Para Reels, tentar as métricas suportadas pela API (`views`, `plays`, `ig_reels_aggregated_all_plays_count`) e consolidar o melhor valor válido em `views`.
5. Não salvar `0` como dado confiável quando a API retornar erro de permissão. Registrar o erro e marcar a métrica como indisponível/parcial.
6. Fazer paginação completa da mídia.
7. Preservar toda curadoria manual existente: case vinculado, formato, visibilidade, destaque e ordem.
8. Posts colaborativos devem continuar em fluxo separado, marcados como `colaboracao` e com métricas públicas validadas/manual, sem fingir que são Insights privados da Next.
9. A UI deve deixar explícito:
   - origem da conexão usada (Facebook Pages ou Instagram Login);
   - origem das métricas;
   - erros de permissão, quando existirem;
   - nunca exibir zero como se fosse um Insight válido quando a API não forneceu o dado.
10. Manter token e Page Access Token apenas no backend.

## Critérios de aceite
- Ao sincronizar uma mídia própria com Insights disponíveis, Views e Alcance deixam de aparecer como 0 indevidamente.
- Se a Meta negar a métrica, o card mostra `Indisponível` / diagnóstico, e não zero.
- Sincronização preserva links, thumbnails, case, formato e status já curados.
- Colaborações continuam importáveis/vinculáveis sem misturar métricas públicas com Insights privados.
- Build, typecheck, lint e testes frontend passam.
