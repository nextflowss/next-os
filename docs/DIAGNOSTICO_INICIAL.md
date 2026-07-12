# Diagnóstico inicial do Next OS

Data da análise: 12/07/2026  
Repositório analisado: `C:\Projetos\next-os-github`  
Branch: `chore/configurar-codex-nextos`  
Commit de referência: `879638f`  
Estado inicial do Git: limpo

## 1. Escopo e método

O arquivo `AGENTS.md` da raiz foi lido integralmente antes da inspeção (84 linhas). Este diagnóstico foi produzido sem corrigir código, alterar entidades Base44, instalar dependências, refatorar, criar MCPs, agentes ou automações.

Foram realizadas somente inspeções de leitura, as tentativas explícitas de `npm run build` e `npm run lint` e a criação deste arquivo. O estado do Git permaneceu limpo até o momento anterior à criação do diagnóstico.

## 2. Estrutura encontrada

O repositório possui 171 arquivos rastreados:

- `src/`: 142 arquivos da aplicação;
- `base44/`: 16 arquivos de configuração, entidades e funções;
- 13 arquivos de configuração/documentação na raiz.

Estrutura principal:

```text
next-os-github/
├── AGENTS.md
├── README.md
├── package.json
├── package-lock.json
├── vite.config.js
├── eslint.config.js
├── jsconfig.json
├── tailwind.config.js
├── postcss.config.js
├── components.json
├── base44/
│   ├── .app.jsonc
│   ├── config.jsonc
│   ├── entities/                  # 12 schemas de entidades
│   └── functions/                 # 2 funções Deno/Base44
└── src/
    ├── api/                       # cliente Base44
    ├── components/
    │   ├── os/                    # layout autenticado
    │   ├── shared/                # campos, modais, estados de página
    │   └── ui/                    # 49 componentes Radix/shadcn
    ├── data/                      # conteúdo estático do portfólio
    ├── features/os/               # módulos funcionais do Next OS
    ├── hooks/next-os/             # queries e mutations compartilhadas
    ├── lib/                       # autenticação, regras e orquestração
    ├── pages/                     # site público
    ├── pages/os/                  # 16 páginas autenticadas
    ├── types/
    └── utils/
```

Distribuição de `src/`:

| Diretório | Arquivos | Responsabilidade principal |
|---|---:|---|
| `src/components` | 70 | layout, componentes compartilhados e biblioteca visual |
| `src/features` | 27 | fluxos específicos do Next OS |
| `src/pages` | 24 | 8 páginas públicas/login e 16 páginas do OS |
| `src/lib` | 10 | autenticação, regras, segurança IA e orquestração de dados |
| `src/hooks` | 3 | TanStack Query e chaves de cache |
| `src/utils` | 2 | utilitários JS/TS |
| `src/api` | 1 | inicialização do SDK Base44 |
| `src/data` | 1 | dados estáticos do portfólio |
| `src/types` | 1 | tipos do domínio |

Fluxo de negócio documentado e implementado:

```text
Cliente/Lead → Contrato + Produto → Ciclo mensal → Tarefas e Peças → Financeiro
                                      └──────────── IA/Roteiros ────────────┘
```

## 3. Tecnologias identificadas

### Aplicação e dados

- React `18.2.0` e React DOM;
- Vite `6.1.0` com `@vitejs/plugin-react`;
- React Router DOM `6.26.0`;
- Base44 SDK `^0.8.38` e plugin Vite Base44 `^1.0.30`;
- TanStack React Query `^5.84.1` para cache, queries e mutations;
- JavaScript/JSX como linguagem predominante, com TypeScript `^5.8.2` e `checkJs` parcial;
- funções Base44 executadas em Deno e importando `@base44/sdk@0.8.25`.

### Interface

- Tailwind CSS `3.4.17`, PostCSS e Autoprefixer;
- shadcn/ui em modo JavaScript, construído sobre componentes Radix UI;
- Lucide React para ícones;
- Framer Motion para animações;
- Sonner e React Hot Toast para notificações;
- React Hook Form, resolvers e Zod para formulários;
- Recharts, React Leaflet, Three.js e `@hello-pangea/dnd` declarados como dependências de visualização/interação.

### IA, integrações e documentos

- `base44.integrations.Core.InvokeLLM` em Central IA, Propostas, conteúdo, briefing, revisão de tarefa e resumo do dia;
- função backend própria para OpenAI Chat Completions, configurada com o modelo `gpt-4.1`;
- Google Drive API por conector Base44 e secrets de ambiente;
- geração/exportação de PDFs e impressão com jsPDF, html2canvas e HTML de impressão;
- Stripe React/JS declarado para pagamentos, sem fluxo principal identificado nesta inspeção.

### Qualidade e build

- ESLint `9.19.0` em configuração flat;
- script de typecheck com `tsc` sobre `jsconfig.json`;
- `package-lock.json` no formato lockfile v3;
- nenhum framework de testes, arquivo de teste ou configuração de CI rastreado.

## 4. Scripts do `package.json`

| Script | Comando |
|---|---|
| `npm run dev` | `vite` |
| `npm run build` | `vite build` |
| `npm run lint` | `eslint . --quiet` |
| `npm run lint:fix` | `eslint . --fix` |
| `npm run typecheck` | `tsc -p ./jsconfig.json` |
| `npm run preview` | `vite preview` |

`lint:fix` não foi executado porque modificaria arquivos. `typecheck` não foi executado porque não foi solicitado e as dependências locais não estão instaladas.

## 5. Mapa das entidades Base44

As relações são armazenadas como IDs em campos `string`; não foram encontradas chaves estrangeiras declarativas nos schemas.

| Entidade | Papel e vínculos principais | Obrigatórios / estados relevantes | RLS declarada no schema |
|---|---|---|---|
| `AppConfig` | configuração legada com campo `openai_key`; não há uso ativo encontrado no frontend/backend atual | nenhum campo obrigatório | não declarada |
| `Catalogo` | produtos, preços, escopo, quantidades, regras financeiras e exposição no site | `nome_produto`; tipo `recorrencia`, `assinatura`, `projeto` ou `one-demand`; status `ativo`, `inativo`, `interno`, `rascunho` | leitura sem condição; escrita/exclusão por admin |
| `Cliente` | CRM, PII, origem, status e IDs das pastas Google Drive | `nome`; status `lead`, `ativo`, `pausado`, `encerrado` | criação/leitura sem condição; atualização/exclusão por responsável interno ou admin |
| `Contrato` | vincula `cliente_id` e `produto_catalogo_id`; valores, datas, renovação e SLA | `nome_contrato`, `cliente_id`; status `ativo`, `pausado`, `encerrado`, `proposta` | criação/leitura sem condição; atualização/exclusão por criador ou admin |
| `CicloMensal` | execução mensal de contrato/produto por cliente; progresso, saúde e pasta | `nome_ciclo`, `cliente_id`; vínculos com contrato/produto; seis estados operacionais | criação/leitura sem condição; atualização/exclusão por criador ou admin |
| `Tarefa` | tarefas de produção vinculadas a cliente/ciclo, prazo, responsável e checklist | `titulo`; status `pendente`, `em_andamento`, `revisao`, `concluida`, `cancelada` | criação/leitura sem condição; atualização por responsável/criador/admin; exclusão por criador/admin |
| `PecaConteudo` | fila editorial por cliente/ciclo, canal, tipo, prazo, publicação e roteiro | `nome_peca`; status `briefing`, `roteiro`, `producao`, `revisao_interna`, `aguardando_aprovacao`, `aprovado`, `publicado`, `cancelado` | criação/leitura sem condição; atualização por responsável/criador/admin; exclusão por criador/admin |
| `Financeiro` | cobrança vinculada a cliente, contrato e ciclo; vencimento, pagamento e comprovante | `registro_financeiro`, `cliente_id`; status de pagamento e saúde financeira | criação por admin; leitura/atualização/exclusão por criador ou admin |
| `Trabalho` | portfólio/case, vinculado opcionalmente ao cliente e publicado no site | `nome_do_trabalho` | não declarada |
| `ConversaIA` | histórico por tipo, cliente, ciclo ou peça; controla arquivamento e indicadores | `titulo`, `tipo`; seis tipos e quatro estados | somente o criador lê, atualiza e exclui; criação sem condição |
| `MensagemIA` | mensagens ordenadas de uma `ConversaIA` | `conversa_id`, `conteudo`, `role` | somente o criador lê, atualiza e exclui; criação sem condição |
| `RegistroIA` | auditoria genérica de ações de IA/automação, antes/depois, aprovação e erro | `tipo_acao`, `origem`, `descricao` | criação/leitura sem condição; atualização/exclusão por admin |

### Relações centrais

- `Cliente` é a entidade central.
- `Contrato` referencia `Cliente` e `Catalogo`.
- `CicloMensal` referencia `Cliente`, `Contrato` e `Catalogo`.
- `Tarefa` e `PecaConteudo` referenciam `Cliente` e `CicloMensal`.
- `Financeiro` referencia `Cliente`, `Contrato` e `CicloMensal`.
- `Trabalho` referencia `Cliente`.
- `ConversaIA` pode referenciar `Cliente`, `CicloMensal` e `PecaConteudo`; `MensagemIA` referencia `ConversaIA`.
- `RegistroIA` usa `entidade_afetada` e `registro_id` como referência genérica.

### Operações Base44 usadas pelo frontend

- entidades: `list`, `filter`, `get`, `create`, `update` e `delete`;
- autenticação: `auth.me`, `auth.redirectToLogin` e `auth.logout`;
- funções: `functions.invoke`;
- IA gerenciada: `integrations.Core.InvokeLLM`;
- conector server-side: `connectors.getConnection("googledrive")` sob service role.

## 6. Funções Base44

| Função | Entrada e autorização | Responsabilidade | Chamadores |
|---|---|---|---|
| `createClientDriveFolder` | usuário autenticado; recebe `clienteId` ou `event.entity_id` | busca o cliente como service role, evita repetição se `driveFolderId` existe, cria pasta raiz e sete subpastas no Google Drive, compartilha com e-mails configurados e grava os IDs/URL em `Cliente` | modal de cliente |
| `generateRoteiroIA` | usuário autenticado; recebe `messages`; aceita `check_only` | verifica o secret `OPENAI_API_KEY`, chama OpenAI Chat Completions com `gpt-4.1`, temperatura `0.8` e limite de 16.000 tokens, retornando o conteúdo ou erro normalizado | Roteiros IA e diagnóstico de configuração |

Outros recursos de IA não passam por essas funções: Central IA, Propostas IA, organização de briefing, revisão de tarefa, resumo do dia e geração de conteúdo chamam `base44.integrations.Core.InvokeLLM` diretamente.

## 7. Páginas e módulos principais

### Site público e autenticação

| Rota | Página | Função |
|---|---|---|
| `/` | `Home` | apresentação institucional, portfólio e chamadas comerciais |
| `/sobre` | `Sobre` | história e pilares da NEXT |
| `/clientes` | `Clientes` | apresentação de clientes/marcas |
| `/trabalhos` | `Trabalhos` | portfólio público |
| `/produtos` | `Produtos` | catálogo público carregado do Base44 |
| `/contato` | `Contato` | contato comercial |
| `/quiz` | `Quiz` | captação de lead e criação de `Cliente` |
| `/login` | `EntrarOS` | redirecionamento para autenticação Base44 |

### Next OS autenticado

| Grupo | Rota | Página / responsabilidade |
|---|---|---|
| Hoje | `/os/hoje` | pendências do dia, atrasos, aprovações, cobranças e ciclos em atenção |
| Comercial | `/os/clientes` | CRM de leads/clientes e pastas Drive |
| Comercial | `/os/propostas` | geração conversacional de propostas com IA e exportação em PDF |
| Comercial | `/os/contratos` | contratos, códigos, produtos, abertura de ciclos e cobranças |
| Comercial | `/os/financeiro` | cobranças, vencimentos, pagamentos, renovação e saúde financeira |
| Produção | `/os` | dashboard de métricas operacionais e financeiras |
| Produção | `/os/ciclos` | ciclos mensais, progresso, saúde, peças e fluxo completo |
| Produção | `/os/pecas` | quadro editorial de peças, publicação, tarefas e roteiro IA |
| Produção | `/os/roteiros` | chat e histórico de roteiros com IA |
| Produção | `/os/tarefas` | tarefas, prioridades, prazos, responsáveis e assistentes de IA |
| Inteligência | `/os/central-ia` | consulta de contexto e execução de CRUD orientado por LLM |
| Inteligência | `/os/registro-ia` | consulta do log `RegistroIA` |
| Produtos/Portfólio | `/os/catalogo` | catálogo operacional e visibilidade pública |
| Produtos/Portfólio | `/os/trabalhos` | gestão dos cases do portfólio |
| Sistema | `/os/docs` | documentação interna do fluxo mensal |
| Sistema | `/os/config` | diagnóstico de vínculos e status da OpenAI |

Módulos funcionais em `src/features/os/`:

- `clientes`: formulário e integração de pasta Drive;
- `contratos`: formulário, geração de ciclo e cobranças;
- `catalogo`: formulário e schema de produtos;
- `ciclos`: geração de peças;
- `pecas`: formulário, geração de tarefas e conteúdo por IA;
- `roteiros`: chat, conversas, parser e exportações para cliente/videomaker;
- `propostas`: reconhecimento e exportação de proposta em PDF;
- `centralIA`: execução de ações e exportação de relatório;
- `shared`: briefing, resumo do dia e revisão de tarefa com IA.

Camadas transversais:

- `src/lib/nextos.js`: regras de status/saúde, códigos de contrato, sincronização, parcelamento e criação do fluxo contrato → ciclo → tarefas/peças/financeiro;
- `src/hooks/next-os/useNextOS.js`: consultas, mutations, invalidação de cache e agregações de página;
- `src/lib/AuthContext.jsx`: estado de autenticação Base44;
- `src/lib/ia-security.js` e `src/lib/registroIA.js`: matriz de risco e auditoria de ações de IA;
- `src/components/os/OSLayout.jsx`: navegação autenticada agrupada por área.

## 8. Resultado do build

Comando solicitado e invocado:

```text
npm run build
```

Resultado: **não validado; encerrado com código 1 antes de iniciar o Vite**.

Mensagem principal:

```text
npm : O termo 'npm' não é reconhecido como nome de cmdlet, função,
arquivo de script ou programa operável.
```

Condições observadas:

- não há `node` ou `npm` no `PATH` do shell;
- o runtime auxiliar do Codex contém `node.exe`, mas não contém `npm`;
- não existe `node_modules/` no repositório;
- não existe `dist/` antes/depois da tentativa;
- nenhuma dependência foi instalada, conforme a restrição.

Interpretação: este resultado não comprova falha nem sucesso do código-fonte; comprova apenas que o ambiente atual não consegue iniciar o script.

## 9. Resultado do lint

Comando solicitado e invocado:

```text
npm run lint
```

Resultado: **não validado; encerrado com código 1 antes de iniciar o ESLint**.

Mensagem principal:

```text
npm : O termo 'npm' não é reconhecido como nome de cmdlet, função,
arquivo de script ou programa operável.
```

Interpretação: não há evidência de aprovação ou reprovação das regras ESLint. A limitação é do ambiente, não um diagnóstico de lint do código.

## 10. Problemas encontrados

### 10.1 Validação bloqueada pelo ambiente

Build e lint ficaram inconclusivos porque o ambiente não oferece `npm` e o repositório não possui dependências instaladas. A análise não instalou nada.

### 10.2 Estados de `PecaConteudo` divergentes entre Base44 e frontend

O schema Base44 aceita:

```text
briefing, roteiro, producao, revisao_interna,
aguardando_aprovacao, aprovado, publicado, cancelado
```

O formulário, o quadro e mutations do frontend usam:

```text
briefing, roteiro, producao, revisao,
aprovacao, concluida, publicado, cancelado
```

Consequências já visíveis no código:

- ao desmarcar uma peça publicada, a mutation grava `concluida`, ausente no schema Base44;
- o contador de aprovação procura `aprovacao`, enquanto dashboard/Hoje procuram `aguardando_aprovacao`;
- o board principal usa colunas diferentes das usadas por dashboard, Central IA e schema Base44.

### 10.3 Campos de peça usados no frontend, mas ausentes no schema Base44

O frontend lê/grava `roteiros_ia`, `descricao`, `orcamento` e `tarefa_id` em `PecaConteudo`, mas esses campos não existem em `base44/entities/PecaConteudo.jsonc`. Dependendo da validação da plataforma, podem ser rejeitados, descartados ou produzir dados fora do contrato esperado.

### 10.4 Estados de `Tarefa` divergentes

O frontend oferece os estados `aprovacao` e `publicacao`, mas o enum Base44 de `Tarefa.status` não contém esses valores. Os mesmos termos existem em `Tarefa.tipo`, indicando provável mistura entre etapa/tipo e estado.

### 10.5 Valor divergente em `Catalogo.tipo_contrato`

O schema Base44 e o site público esperam `one-demand`, enquanto os três itens padrão One-Demand usam `one_demand`. Isso pode impedir o seed/salvamento ou gerar classificação/estilo inconsistente.

### 10.6 Configuração de IA exibida de forma inconsistente

O backend `generateRoteiroIA` usa `gpt-4.1`, mas `/os/config` exibe `gpt-4o-mini`. Comentários ainda afirmam uso de `AppConfig`, embora o fluxo atual use Secrets Base44. A entidade `AppConfig.openai_key` ficou sem consumidor identificado.

### 10.7 Cobertura estática e automação de qualidade limitadas

- não há testes rastreados, script `test` ou CI;
- 30 arquivos usam `// @ts-nocheck`, incluindo páginas e regras centrais;
- o `jsconfig.json` tem escopo parcial e referencia `src/Layout.jsx`, que não existe;
- o ESLint cobre principalmente `src/components` e `src/pages`, ignorando `src/lib`, `src/components/ui` e, pela seleção atual, não inclui explicitamente `src/features`, `src/hooks`, `src/api` nem `base44/functions`;
- o README ainda é o texto genérico de um projeto Base44 e não descreve a arquitetura/execução específica do Next OS.

### 10.8 Integridade referencial dependente da aplicação

Os vínculos são strings, sem restrições/cascatas declaradas. Exclusões diretas de cliente, contrato, catálogo ou peça não limpam nem bloqueiam automaticamente todos os dependentes. A tela de configuração verifica somente quatro classes de órfãos.

### 10.9 Consultas com limites fixos e sem paginação

As páginas carregam e agregam dados no navegador com limites de 100, 200, 300 ou 500 registros. Ao ultrapassar esses limites, métricas, buscas, contexto de IA e sincronizações podem ficar silenciosamente incompletos.

### 10.10 Versões Base44 diferentes

O frontend declara SDK `^0.8.38`, mas as funções Deno fixam `@base44/sdk@0.8.25`. Não foi possível validar compatibilidade por build/testes.

## 11. Riscos principais

| Nível | Risco | Evidência e impacto potencial |
|---|---|---|
| Crítico | autorização/RLS de dados internos | `Cliente`, `Contrato`, `CicloMensal`, `Tarefa`, `PecaConteudo` e `RegistroIA` possuem leitura e/ou criação sem condição no schema; o cliente Base44 é iniciado com `requiresAuth: false`. A rota privada do React não substitui controle no backend. Confirmar a semântica efetiva da RLS é prioritário, sobretudo para PII e operação. |
| Crítico | ações de IA com proteção apenas por prompt/frontend | Central IA interpreta blocos produzidos pela LLM e executa `create`, `update` ou `delete` diretamente no SDK. `executeAction` não aplica a matriz de `ia-security.js`; uma operação perigosa emitida como `%%ACTION%%` pode evitar a confirmação. O log falha silenciosamente e não usa `RegistroIA` nesse fluxo. |
| Alto | exposição de dados a modelos externos | Central IA monta contexto com nomes, e-mails, WhatsApp, contratos, valores, cobranças e operação antes de chamar a LLM. Não foi encontrada minimização, mascaramento, consentimento, política de retenção ou filtro por necessidade. |
| Alto | inconsistência e perda de dados | enums e campos divergentes de peça/tarefa/catálogo podem causar falhas de gravação, itens fora das colunas, contadores incorretos ou dados descartados. |
| Alto | operações compostas não atômicas | criação de ciclo, tarefas, peças, financeiro e pastas Drive executa várias chamadas sequenciais. Falhas parciais podem deixar duplicações/órfãos; a função Drive só marca idempotência ao final e usa service role após apenas verificar que há um usuário autenticado. |
| Médio | métricas incompletas com crescimento | limites fixos e junções no cliente podem omitir registros sem alertar, afetando dashboard, diagnóstico, IA e financeiro. |
| Médio | regressões sem detecção automática | ausência de testes/CI, cobertura estreita de lint/typecheck e muitos `@ts-nocheck` deixam fluxos financeiros e automações sem rede de segurança. |
| Médio | segredo legado no modelo de dados | `AppConfig` contém `openai_key`, não possui RLS declarada e não tem uso ativo encontrado. Se houver registros preenchidos, deve-se verificar exposição e remover/migrar somente após análise de dependências. |

## 12. Cinco próximas prioridades recomendadas

1. **Restabelecer validação reprodutível.** Em ambiente autorizado, padronizar a versão de Node/npm, executar a instalação bloqueada pelo lockfile (`npm ci`) e rodar `build`, `lint` e `typecheck`; depois automatizar esses checks em CI.
2. **Auditar autenticação e RLS do Base44.** Classificar entidades públicas versus internas, testar acesso anônimo e por papel, restringir PII/financeiro/operação, revisar `AppConfig` e adicionar autorização explícita às funções com service role.
3. **Unificar o contrato de dados sem alterar entidades às cegas.** Definir a taxonomia canônica de estados e campos de `PecaConteudo`, `Tarefa` e `Catalogo`; mapear dados existentes e consumidores antes de qualquer mudança/migração Base44.
4. **Endurecer a execução da Central IA.** Mover a autorização para uma camada server-side com allowlist de entidade/campo/operação, validação de payload, confirmação verificável para ações sensíveis, auditoria obrigatória em `RegistroIA` e minimização dos dados enviados à LLM.
5. **Criar proteção para os fluxos críticos e para escala.** Adicionar testes do fluxo cliente → contrato → ciclo → tarefas/peças → financeiro, idempotência/recuperação de falhas parciais, regras contra órfãos e paginação/consultas agregadas no backend.

## 13. Arquivos modificados

- `docs/DIAGNOSTICO_INICIAL.md` — criado por esta análise.

Nenhum arquivo de código-fonte ou entidade Base44 foi alterado.
