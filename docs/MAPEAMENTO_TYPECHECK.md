# Mapeamento do typecheck do Next OS

Data da análise: 12/07/2026  
Repositório: `C:\Projetos\next-os-github`  
Escopo: diagnóstico somente; nenhum código, configuração, dependência ou entidade Base44 foi alterado.

## Resumo da execução

O script configurado no projeto é:

```text
npm run typecheck
tsc -p ./jsconfig.json
```

A chamada por `npm` não iniciou porque `npm` não está disponível no `PATH` deste ambiente. Como `node_modules` e o TypeScript `5.8.2` já estavam presentes, o mesmo compilador foi executado diretamente com o runtime Node fornecido pelo ambiente, sem instalar dependências:

```text
node.exe node_modules/typescript/bin/tsc -p ./jsconfig.json --pretty false
```

Resultado do compilador: **reprovado**, código de saída **2**, com **217 diagnósticos em 21 arquivos**.

Distribuição por código TypeScript:

| Código | Quantidade |
|---|---:|
| `TS2739` | 88 |
| `TS2339` | 64 |
| `TS2322` | 33 |
| `TS2345` | 13 |
| `TS2741` | 10 |
| `TS2559` | 6 |
| `TS2769` | 2 |
| `TS2554` | 1 |
| **Total** | **217** |

Os 217 diagnósticos não correspondem a 217 defeitos independentes. A maior parte é efeito em cascata de poucos contratos compartilhados inferidos incorretamente em JavaScript.

## 1. Erros agrupados por arquivo

| Arquivo | Erros | Códigos | Causa predominante |
|---|---:|---|---|
| `src/features/os/catalogo/CatalogoModal.jsx` | 40 | `TS2322`, `TS2345`, `TS2559`, `TS2739`, `TS2741` | 30 usos de `FormField`, tipos do formulário, mutation inferida como `void` e cascata dos componentes de diálogo |
| `src/features/os/clientes/ClienteModal.jsx` | 34 | `TS2322`, `TS2345`, `TS2559`, `TS2739`, `TS2741` | 25 usos de `FormField`, resolver do formulário, mutation `void` e cascata do diálogo |
| `src/features/os/pecas/PecaModal.jsx` | 30 | `TS2322`, `TS2345`, `TS2559`, `TS2739`, `TS2741`, `TS2769` | 17 usos de `FormField`, campos ausentes do schema local, conversão `string`/`number`, mutation `void` e diálogo |
| `src/features/os/contratos/ContratoModal.jsx` | 27 | `TS2322`, `TS2345`, `TS2559`, `TS2739`, `TS2741` | 15 usos de `FormField`, props de `SearchableSelect`, duas mutations `void`, resolver e diálogo |
| `src/hooks/next-os/useNextOS.js` | 26 | `TS2339`, `TS2345` | variáveis de `useMutation` contextualizadas como `void` |
| `src/components/shared/SearchableSelect.jsx` | 8 | `TS2322`, `TS2559` | props perdidas nos wrappers `forwardRef` de Button, Popover e Command |
| `src/lib/app-params.js` | 8 | `TS2339` | união `Map | Storage` e ausência do tipo de `import.meta.env` |
| `src/components/ui/command.jsx` | 8 | `TS2322`, `TS2339` | props dos componentes `forwardRef` inferidas como `{}` e cascata interna |
| `src/pages/Quiz.jsx` | 7 | `TS2339` | estado `answers` inferido estritamente como `{}` |
| `src/components/ui/alert-dialog.jsx` | 6 | `TS2339` | props dos componentes `forwardRef` inferidas como `{}` |
| `src/components/ui/dialog.jsx` | 5 | `TS2339` | `className` e `children` ausentes do tipo inferido pelo `forwardRef` |
| `src/components/ui/button.jsx` | 4 | `TS2339` | `className`, `variant`, `size` e `asChild` ausentes do tipo inferido |
| `src/components/shared/BaseModal.jsx` | 3 | `TS2322` | cascata dos tipos de DialogContent, DialogTitle e DialogDescription |
| `src/components/ui/popover.jsx` | 3 | `TS2339` | `className`, `align` e `sideOffset` ausentes do tipo inferido |
| `src/pages/os/OSCatalogo.jsx` | 2 | `TS2339`, `TS2345` | variável e argumento da mutation de visibilidade inferidos como `void` |
| `src/features/os/contratos/GerarCicloDialog.jsx` | 1 | `TS2345` | payload da mutation de ciclo incompatível com `void` |
| `src/features/os/pecas/peca.schema.js` | 1 | `TS2769` | `z.enum` recebe `string[]`, não uma tupla não vazia tipável |
| `src/lib/AuthContext.jsx` | 1 | `TS2554` | `createContext` chamado sem valor inicial |
| `src/pages/Home.jsx` | 1 | `TS2741` | prop `size` de `ThemeToggle` inferida como obrigatória |
| `src/pages/os/OSClientes.jsx` | 1 | `TS2322` | `title` não pertence a `LucideProps` |
| `src/pages/os/OSPecas.jsx` | 1 | `TS2339` | variável da mutation de publicação inferida como `void` |
| **Total** | **217** |  |  |

## 2. Erros agrupados por causa

| Causa-raiz | Diagnósticos associados | Evidência |
|---|---:|---|
| Props de componentes JavaScript inferidas como obrigatórias | 90 | 87 ocorrências em `FormField`, 2 em `SearchableSelect` e 1 em `ThemeToggle`; props opcionais em runtime não possuem contrato JSDoc/TypeScript ou valor padrão suficiente para a inferência |
| Props perdidas em wrappers `React.forwardRef` | 65 | 24 erros nas definições de `alert-dialog`, `button`, `command`, `dialog` e `popover`, mais 41 erros em consumidores e composições |
| Variáveis de `useMutation` inferidas como `void` | 35 | 26 erros no hook compartilhado e 9 em modais/páginas consumidores |
| React Hook Form, Zod e schemas locais incompatíveis | 10 | 4 resolvers incompatíveis, 1 `z.enum`, 1 chave dinâmica de catálogo, 3 usos de campos ausentes no schema local de peça e 1 atribuição `number` em campo inferido como `string` |
| Tipagem de ambiente e armazenamento em `app-params.js` | 8 | 5 operações Web Storage sobre `Map | Storage` e 3 acessos a `import.meta.env` sem os tipos do Vite |
| Estado vazio de respostas do Quiz | 7 | `useState({})` impede acesso tipado aos sete campos enviados para `Cliente.create` |
| Contexto React sem valor inicial | 1 | assinatura de `createContext` exige um argumento |
| Prop incompatível em ícone Lucide | 1 | `AlertTriangle` recebe `title`, ausente de `LucideProps` |
| **Total** | **217** |  |

## 3. Erros de tipos Base44

### Cobertura Base44 atual

O compilador emitiu **zero diagnósticos diretamente contra tipos gerados das entidades Base44**, mas isso não significa que os contratos estejam corretos. Atualmente:

- `src/types/next-os.js` contém apenas `export {}`;
- o `EntityTypeRegistry` do SDK Base44 permanece vazio;
- o SDK usa o fallback dinâmico `EntityHandler<any>` para entidades não registradas;
- os arquivos `base44/entities/*.jsonc` não fazem parte do programa TypeScript e não são convertidos em tipos pelo script atual.

Consequentemente, nomes de campos, obrigatoriedade, enums e tipos de payload enviados por `create` e `update` não são confrontados com os schemas Base44 durante este typecheck.

### Diagnósticos relacionados aos fluxos Base44

| Grupo | Diagnósticos | Leitura correta |
|---|---:|---|
| CRUD Base44 encapsulado em React Query | 35 | os erros de `useNextOS.js` e consumidores acontecem porque `useMutation` infere as variáveis como `void`; a causa imediata é React Query/JavaScript, não o schema Base44 |
| Campos de `PecaConteudo` presentes no Base44, mas ausentes no schema Zod local | 3 | `comentario_cliente` e `prompt_ia` existem em `base44/entities/PecaConteudo.jsonc`, mas não em `pecaFormSchema`; `setValue`/`watch` os rejeitam em `PecaModal.jsx` |
| Payload do Quiz para `Cliente` | 7 | os campos existem no schema `Cliente`; os erros vêm do estado `answers` inferido como `{}`, não de divergência com Base44 |

### Divergências que o typecheck não consegue detectar hoje

- `pecaFormSchema` contém `descricao`, `orcamento` e `tarefa_id`, ausentes do schema atual de `PecaConteudo`.
- `PecaModal.jsx` converte `orcamento` para número, enquanto o schema Zod local o declara como string; isso produz 1 erro TypeScript e também exige decidir qual é o contrato de dados correto antes de qualquer ajuste.
- `catalogoFormSchema.tipo_contrato` aceita qualquer string, enquanto `Catalogo.jsonc` restringe o campo a `recorrencia`, `assinatura`, `projeto` ou `one-demand`.
- Alterar ou gerar tipos Base44 agora pode revelar erros adicionais fora dos 217 atuais. Essa etapa deve ser precedida por análise dos dados existentes, consumidores, enums e operações; não é candidata a correção cega em lote.

## 4. Erros de componentes React

### Componentes compartilhados

- `FormField` responde sozinho por **87 diagnósticos**. Em JavaScript com `checkJs`, a desestruturação sem contrato explícito faz `htmlFor`, `error`, `required`, `description` e `className` parecerem obrigatórios, embora o componente trate vários deles como opcionais.
- `SearchableSelect` gera **2 diagnósticos próprios de contrato** porque `disabled` e `className` são inferidos como obrigatórios em consumidores, além de receber 8 erros em cascata dos componentes UI usados internamente.
- `ThemeToggle` gera 1 erro porque `size` não tem valor padrão na assinatura, embora o corpo aplique fallback.

### Wrappers `forwardRef`

Os cinco arquivos UI afetados desestruturam props dentro de `React.forwardRef` sem declarar o tipo do elemento/props. O TypeScript infere `{}` e remove `children`, `className` e props específicas dos componentes Radix/cmdk. Isso produz:

- **24 erros nas próprias definições**;
- **41 erros em BaseModal, SearchableSelect, Command e nos quatro modais com AlertDialog**;
- **65 diagnósticos no total** para uma mesma família de causa.

### Formulários React

Os quatro modais principais apresentam incompatibilidade entre o tipo inferido por `useForm`, os valores padrão e o input/output do resolver Zod. Campos com `.default()` e `z.coerce` são opcionais na entrada e definidos na saída, mas a inferência atual mistura os dois contratos. Há 4 erros de resolver, um por modal.

Há ainda erros locais em `PecaModal`/`peca.schema.js` e `CatalogoModal`: campos usados fora do schema, enum construído como `string[]`, chave dinâmica não estreitada e conversão de `orcamento` para outro tipo.

### Estado e APIs React

- `Quiz.jsx`: `answers` é inferido como `{}` e gera 7 erros de propriedade.
- `AuthContext.jsx`: `createContext()` sem valor inicial gera 1 erro.
- `OSClientes.jsx`: a prop `title` passada diretamente ao ícone Lucide gera 1 erro; o texto acessível deve usar uma estrutura compatível com o componente.

## 5. Erros e lacunas de configuração

### Diagnósticos de configuração/ambiente presentes na saída

- `jsconfig.json` define `types: []`; por isso `ImportMeta` não recebe `env` dos tipos do Vite. São 3 erros em `src/lib/app-params.js`.
- O fallback SSR de `app-params.js` usa `new Map()`, mas o fluxo comum o trata como Web Storage. A união inferida `Map | Storage` não oferece `setItem`, `getItem` ou `removeItem`, gerando 5 erros. Esta parte exige ajuste de contrato no código, não apenas configuração.

### Cobertura efetiva do typecheck

O `jsconfig.json` não cobre todo o projeto:

- existem **140 arquivos** `.js`/`.jsx` em `src`;
- `tsc --showConfig` identifica apenas as **24 páginas JSX** como arquivos-raiz;
- `src/components/**/*.js` não encontra arquivos, pois os 70 componentes usam a extensão `.jsx`;
- `src/Layout.jsx` está listado, mas não existe;
- imports das páginas expandem o programa para **73 arquivos de `src`**;
- desses 73, **29 possuem `// @ts-nocheck`**, restando somente **44 arquivos sem essa supressão**;
- `exclude` impede descoberta como raiz, mas não impede que `src/components/ui`, `src/lib`, `src/api`, `src/features` e `src/hooks` entrem no programa quando importados. Por isso há erros em diretórios nominalmente excluídos;
- `skipLibCheck: true` evita validar as declarações das dependências.

Portanto, os 217 diagnósticos representam apenas a parte atualmente alcançada e não suprimida. Corrigi-los não garante, por si só, que todo o Next OS esteja tipado.

## 6. Erros que impedem build

É necessário separar duas portas de qualidade:

1. **Typecheck:** os 217 diagnósticos impedem a aprovação de `npm run typecheck`; o compilador termina com código 2.
2. **Build Vite:** `npm run build` executa somente `vite build`. Não há `prebuild`, chamada a `tsc` ou script composto no `package.json`. Assim, os erros TypeScript não estão atualmente conectados ao script de build e, isoladamente, não comprovam que o bundle Vite falha.

O build Vite não foi usado como substituto do typecheck nesta análise. Além de ser outra validação, ele poderia reescrever `dist`, contrariando o limite desta tarefa de criar somente este relatório. Em qualquer CI ou fluxo que exija build **e** typecheck, a entrega está bloqueada pelo typecheck.

Prioridade de bloqueio dentro do typecheck:

- contratos de componentes compartilhados: 155 erros (`forwardRef` + props opcionais);
- mutations: 35 erros;
- formulários/schemas locais: 10 erros;
- ambiente/armazenamento: 8 erros;
- erros React pontuais: 9 erros.

## 7. Erros que podem ser corrigidos em lote

| Lote recomendado | Potencial de redução | Limite de segurança |
|---|---:|---|
| Tipar consistentemente os wrappers `forwardRef` de AlertDialog, Button, Command, Dialog e Popover | 65 | usar os tipos dos primitives subjacentes; validar cada família visual após o ajuste |
| Declarar corretamente props opcionais de `FormField`, `SearchableSelect` e `ThemeToggle` | 90 | preferir contrato JSDoc/TypeScript explícito; não tornar props opcionais sem confirmar uso/runtime |
| Declarar os tipos das variáveis das mutations de `useNextOS.js` | 35 | preservar payloads, invalidações, mensagens e operações Base44 existentes |
| Padronizar os quatro `useForm` com distinção entre input e output dos schemas Zod | 4 | tratar `z.coerce` e `.default()` sem casts amplos |
| Disponibilizar os tipos do ambiente Vite | 3 | alteração futura de configuração/tipos; não executada nesta tarefa |
| Tipar o estado `answers` do Quiz | 7 | alinhar as chaves ao payload real de `Cliente`, mantendo campos opcionais |
| Criar um adaptador comum com interface Web Storage para o fallback SSR | 5 | confirmar comportamento em browser e SSR; não substituir silenciosamente a persistência |
| Ajustes pontuais de `createContext` e acessibilidade do ícone | 2 | pequenas correções independentes |

Não devem entrar em lote automático: mudanças em `base44/entities`, escolha do tipo de `orcamento`, inclusão/remoção de campos de `PecaConteudo`, geração de tipos Base44 e ampliação global do `include`. Essas ações podem alterar contratos de dados ou revelar novos erros e exigem análise separada.

## 8. Ordem recomendada de correção

1. **Corrigir os wrappers UI `forwardRef`.** Elimina a base de 65 erros e restaura os contratos de componentes Radix/cmdk antes de avaliar consumidores.
2. **Tipar props dos componentes compartilhados.** Tratar `FormField`, `SearchableSelect` e `ThemeToggle`; potencial de remover mais 90 diagnósticos sem mexer em dados.
3. **Tipar as variáveis das mutations.** Corrigir `useNextOS.js` primeiro e depois revalidar os nove erros em consumidores; preservar integralmente as operações Base44.
4. **Auditar o contrato de `PecaConteudo`.** Comparar schema Base44, schema Zod, dados existentes e consumidores de `comentario_cliente`, `prompt_ia`, `descricao`, `orcamento` e `tarefa_id` antes de qualquer alteração de entidade.
5. **Alinhar os formulários Zod/React Hook Form.** Resolver input/output, enum de peça, chave dinâmica do catálogo e tipo de `orcamento` após a decisão do passo anterior.
6. **Resolver ambiente e erros React locais.** Tratar Vite `ImportMetaEnv`, adaptador de storage, estado do Quiz, contexto e ícone.
7. **Obter typecheck verde no escopo atual.** Reexecutar o mesmo comando e confirmar zero diagnósticos antes de ampliar cobertura.
8. **Ampliar cobertura de forma incremental.** Incluir extensões/diretórios ausentes, remover `@ts-nocheck` por módulo e gerar/adotar tipos Base44 somente após mapear dependências; então considerar integrar typecheck ao build/CI.

## Arquivo criado

- `docs/MAPEAMENTO_TYPECHECK.md`

Nenhum outro arquivo foi alterado por esta tarefa.
