# Catálogo: edição nativa nominal de um rascunho privado

**Escopo confirmado:** no Catálogo → Produtos, reutilizar “Editar”, os rótulos
“Especificação” e “Observação” e o modal do sistema. A edição só aparece após
o backend confirmar a capacidade. A listagem convencional não revela as flags
de site a admins de empresas comuns; não inferimos seu valor no navegador.
Fechar e atualizar a lista somente após confirmação de gravação. Uma resposta
perdida mantém formulário e UUID enquanto for a mesma intenção. Outra aba
não pode substituir a edição anterior com revisão desatualizada. O fluxo
legado continua inalterado. Outras operações nativas continuam somente leitura
ou indisponíveis, sem chamadas que pareçam funcionar.

O parser raiz opcional `catalogDraftMetadataAuthorization` exige exatamente
empresa, identidade, perfil ativo original (com SHA-256 do JSONB), e um único
item. O site é o WWW Google-only, banco operacional exato, e somente o admin
da empresa com módulo Catálogo e permissão original pode solicitar a edição.
O registro deve ser produto em rascunho, explicitamente não arquivado, não
visível nem destacado no site, e não vinculado a contrato, projeto, ciclo ou
simulação de divisão no banco canônico. Ausência de uma flag não é falsa.
Reservamos um prefixo separado no comprovante durável de alterações, sem
extensão de tabela ou concessões, com bloqueio por empresa, validação de
sessão, revisão otimista e rollback se auditoria/recibo falhar. Resposta
contém apenas os dois campos autorizados, ID e revisão. Nenhum preço, custo,
nome, status, oferta, publicação, integração, contrato ou arquivo é alterado.

**Evidência:** três testes direcionados de servidor, namespace, rejeições,
CAS, repetição, isolamento e rollback. Chromium 1365×900 e 390×844 na tela
original com TLS local e PostgreSQL 16.16, papel isolado sem exclusão,
criação, mudança de perfil nem leitura de senhas; duas edições confirmadas e
reabertas após reload, com preço/custo/site/tenant preservados. A perda da
primeira resposta produziu um único recibo para o mesmo UUID. Dois recibos
no total e nenhuma mutação genérica. Marcador:
`NEXTOS_PRIVATE_DRAFT_CATALOG_CHROMIUM_DESKTOP_MOBILE_PG16_OK`.
A prova não usa Google real, Traefik da VPS, registros reais ou chamadas
externas. O ambiente isolado bloqueou apenas fontes externas pelo CSP já
existente, sem afetar a edição.

**NO-GO para ativar em produção com esta evidência isolada.** Antes de liberar,
reconcilie um item realmente elegível e confirme explicitamente a identidade e
o perfil, revise privilégios efetivos, prepare backup/rollback, homologue
a candidata integrada com a revisão ativa pelo proxy em desktop e celular, e
só depois instale a configuração nominal. Não há garantia de que exista um
rascunho elegível entre os registros migrados. Não altere flags antigas só
para criar elegibilidade. Reverter: retirar a configuração nominal e confirmar
que os dois comandos ficam indisponíveis; preservar registros e os recibos.
Sem reinstalação, publicação, renomeação de itens ou efeito financeiro.

## Variante estável, sem indicar um item por vez

O mesmo campo de configuração, desligado por padrão, também aceita
`companyId`, `identityId`, `profileId`, `profileDigest`,
`mode: "private-unlinked-product-drafts"` e
`operation: "update_catalog_draft_metadata"` (sem `itemId`).
A autorização antiga por um único item segue funcionando e a variante não
permite curingas nem outros comandos. Nenhuma configuração é ativada por este
patch. O backend devolve no máximo 200 identificadores de rascunhos
qualificados, em ordem por ID, sem expor flags ou conteúdo; o formulário e o
salvamento continuam revalidando empresa, usuário, perfil, estado do registro e
ausência de vínculos. Um vínculo criado depois da projeção bloqueia o
salvamento. Não há ampliação de privilégios do banco. Reversão: retirar somente
a configuração de catálogo, sem reverter dados ou recibos já confirmados.
