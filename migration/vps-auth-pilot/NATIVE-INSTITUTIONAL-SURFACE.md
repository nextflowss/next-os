# Site institucional nativo: leitura, candidato isolado

A revisão de base é `3eff5da`. O roteador de equipe não tinha um dono para
`/`, `/sobre`, `/clientes`, `/trabalhos` e `/produtos`; a venda nativa
deliberadamente não é proprietária dessas rotas. Em vez de encaminhar o
site para o login ou devolver o pacote inteiro do sistema, este candidato
separa cinco documentos institucionais com os componentes originais. As
rotas de leitura não envolvem Base44, credenciais, dados de sessão ou
escrita. Não há fallback SPA no HTTP, redirecionamento no HTTP, montagem no
runtime da VPS, nem mudança de `/health/ready`.

## Contrato da publicação conferida

`createNativeInstitutionalSurface` requer uma origem oficial exata (raiz **ou**
WWW, sem combinação), o build isolado e `approvedProjection` contendo
`bytes` (Buffer do JSON), `reviewedSha256` (digest aprovado em um registro
de revisão separado do arquivo) e `approvedMediaOrigins` (allowlist HTTPS
explícita do conteúdo conferido). Não gerar a prova apenas calculando o hash
na hora de carregar um backup. Não pôr a exportação ou os registros de
aprovação em código, Git, logs ou endpoint.

O JSON carrega **somente** as chaves `works`, `media`, `products`. As três
listas correspondem aos formatos exatos do resultado público de
`publicPortfolio`, não ao conteúdo bruto de Trabalho, MidiaPortfolio,
Catálogo, clientes ou integrações. Consulte os contratos executáveis em
`native-institutional-surface.mjs`: especificação por chave, limites de
texto/número, nomes e IDs, serviços e entregáveis, métricas e flags.
Os trabalhos e o catálogo precisam conter registros conferidos. Rejeitam-se
campos extras (por exemplo empresa, ACL, token), IDs duplicados, mídias de
trabalho ausente, produto não ativo e qualquer linha não marcada visível.
`galeria`, legado livre e não consumido pela UI, não sai no endpoint.
Só os caminhos exatos GET/HEAD de catálogo e portfólio retornam os JSONs,
sem lookup por empresa e sem aceitar parâmetros. O navegador não envia
cookies nem segue redirecionamentos nas leituras de dados.

### Reutilizar itens do portfólio sem abrir materiais privados

1. Conferir com autorização de leitura a empresa exata e cada registro
   pela origem: Trabalho publicado, visível e não arquivado; mídia visível
   vinculada a esse mesmo trabalho público. Conferir catálogo ativo/visível
   e não arquivado da mesma empresa. Não chamar `publicPortfolio` a fim
   de simular leitura passiva: sua versão Base44 pode atualizar
   MidiaPortfolio ao refrescar a mídia do Instagram. Use uma evidência
   pública publicada já existente e leitura de metadados autorizada, sem
   acionar refresh ou outro fluxo de escrita.
2. Corroborar na superfície institucional original, com observação sem
   escrita, a presença efetivamente publicada do caso e da imagem ou vídeo
   exatos. Para cada um dos 10 binários do inventário de recuperação, se
   houver autorização de reaproveitamento, cruzar o ID de trabalho/mídia,
   referência pública, tipo e a identidade dos bytes (digest conferido).
   Não usar ACL, nome de arquivo, suposta coincidência de título, status do
   backup ou mero acesso por link como prova de publicação. Se a origem
   não permitir uma observação sem escrita, ou as provas não coincidirem,
   omitir o item. Nenhuma das dez mídias foi lida, divulgada ou publicada
   neste candidato.
3. Aprovar a projeção exata de campos públicos com responsável, data,
   origem, contagens e digest separados do arquivo. Revisar as origens
   permitidas e verificar a elegibilidade de cada mídia antes de usar
   links de preview ou hospedagem pública; não levantar ACL de Drive,
   não publicar material interno e não usar cópias desconhecidas. As
   verificações de processo são necessárias mesmo se o schema passar.
   Se preço, exposição ou mídia mudar, regenerar e aprovar a projeção;
   retirar a que perdeu a autorização, não substituir por um backup.
4. Em homologação separada no hostname canônico, validar conteúdo e
   mídia autorizados, navegação e donos das rotas externas. O candidato
   preserva `/entrar` e `/next-os` para seus próprios serviços. A passagem
   interna é uma única navegação; se o roteamento incorreto devolver o
   mesmo HTML no destino, o documento não se redireciona de novo.

## Itens deliberadamente não liberados

`/contato` e `/quiz` precisam uma preparação independente do
`capturePublicLead`: contato depende da entrega de e-mail realmente
autorizada; quiz depende de cadastro CRM e auditoria persistente na
empresa correta, com política de privacidade, limites e confirmação de
entrega. Este pacote não serve essas páginas até ter as operações,
não promete envio, também não retransmite dados para Base44. Não usar
o bundle institucional para legal, login, app, cobrança ou portal.
Não registrar readiness/disponibilidade pública com base no build.

## Verificação local e reversão

- Node: `node --test migration/vps-auth-pilot/native-institutional-surface.test.mjs migration/vps-auth-pilot/native-public-readiness.test.mjs migration/vps-auth-pilot/native-sales-surface.test.mjs`.
- Build: `vite build --config migration/vps-auth-pilot/institutional-ui/vite.config.mjs --configLoader runner`. Sem SDK Base44, app interno, arquivos estáticos indiscriminados ou credenciais.
- Chromium/PW disponíveis localmente: apontar `NEXTOS_QA_PLAYWRIGHT` e
  `NEXTOS_QA_CHROME` para as dependências da homologação isolada e executar
  `node migration/vps-auth-pilot/native-institutional-browser-qa.mjs`.
  O cenário usa WWW resolvido para loopback, TLS com pin de teste e dados
  fictícios, sem pedir nada a provedores nem tocar serviços reais.
- Reversão: não montar (estado atual) ou retirar somente a configuração
  da superfície e restaurar a rota institucional anterior revisada.
  Este candidato não requer migração de schema ou troca de DNS.
