# Contrato individual em PDF

## Aviso jurídico obrigatório

> **O texto contratual deve ser revisado por assessoria jurídica antes do uso definitivo em produção.**

`next_contract_v1` é um template operacional determinístico para homologação. Ele não é parecer jurídico, não substitui análise do caso concreto e não deve ser tratado como versão definitiva sem validação da assessoria jurídica da NEXT.

Como referências normativas primárias para a estrutura geral foram consultados o [Código Civil — Lei nº 10.406/2002](https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm) e a [Lei Geral de Proteção de Dados — Lei nº 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm). A implementação evita fixar papéis absolutos de controlador/operador e não cria multa, juros ou cessão integral sem opção cadastrada.

## Estado anterior

`Contrato` já vinculava `Cliente` e um produto de `Catalogo`, guardando código, nome, status, início/fim, valor mensal, verba de anúncio, renovação booleana, duração, SLA, pasta, observações e texto livre legado. O botão “Imprimir PDF” abria uma janela HTML com os valores do formulário: não havia validação de partes, template versionado, snapshot, hash, emissão ou reprodução histórica.

`Cliente` já possuía tipo PF/PJ, nome, razão social, nome fantasia, CPF/CNPJ, endereço, cidade/UF, CEP, e-mail e telefone. Faltava representante legal estruturado. `Catalogo` já possuía descrição operacional, entrega padrão, inclui/não inclui, quantidades, ajustes, aprovação, preço, tipo de contrato e regra financeira.

Propostas IA são conversas e mensagens; não existe entidade de proposta aceita nem vínculo persistente entre uma proposta e `Contrato`. Por isso esta versão não atribui ao contrato uma origem de proposta inexistente.

## Dados estruturados

### Contratada

O singleton `AppConfig.config_key = next_legal_contracting_party` armazena:

- razão social, nome fantasia e CPF/CNPJ;
- endereço, número, complemento, bairro, cidade, UF e CEP;
- e-mail, telefone e representante;
- foro padrão e URL opcional de logo para evolução futura.

O schema permanece sem RLS direta. `manageContractDocument`, com ADMIN ativo e módulo `configuracoes`, é a única fronteira que consulta ou altera o cadastro completo. `nextosAuthorizedData`, com permissão `use_ai` para `PropostaIA`, projeta somente razão social, nome fantasia e CPF/CNPJ para gerar propostas. Nenhum dado legal é hardcoded no frontend.

### Contratante

O snapshot usa somente o registro `Cliente` reconsultado pelo `cliente_id` do próprio `Contrato`:

- PF: nome completo, CPF e endereço; contato é opcional;
- PJ: razão social, nome fantasia quando cadastrado, CNPJ, endereço e representante legal quando aplicável.

O campo novo `representante_legal_nome` é opcional. A emissão não inventa representante.

### Contrato e Catálogo

Os campos novos de `Contrato` são:

- `tipo_valor`: mensal ou total;
- `forma_pagamento`, `condicoes_pagamento`, `dia_vencimento` e `numero_parcelas`;
- `regra_renovacao`: sem renovação, mediante novo acordo ou automática;
- `escopo_personalizado`;
- `autorizacao_uso_portfolio` e texto personalizado;
- `regra_propriedade_intelectual` e texto personalizado.

O legado `contrato_texto_personalizado` foi preservado para compatibilidade, mas não é interpolado como cláusula. O PDF usa o produto do Catálogo, descrição, entrega, itens `inclui/não inclui`, quantidades, ajustes/aprovação e o escopo customizado cadastrado.

## Campos que bloqueiam a geração

`validateContractPartyData()` bloqueia a prévia/emissão e retorna “Não é possível gerar o contrato ainda.” com uma lista precisa quando faltar:

- Contratada: razão social, CPF/CNPJ, rua/endereço, número, cidade, UF, CEP ou foro;
- Contratante: tipo PF/PJ, nome legal/razão social, CPF/CNPJ, rua, número, cidade, UF ou CEP;
- Contrato: código, título/objeto, Catálogo válido, escopo/entregáveis, valor, natureza do valor, forma e condições de pagamento, início, vigência, regra de renovação, opção de portfólio ou propriedade intelectual;
- texto personalizado quando uma opção estruturada estiver em `personalizado`.

E-mail, telefone, bairro, complemento e representante não são exigidos apenas para preencher espaço.

Além da presença, o backend valida dígitos verificadores de CPF/CNPJ, formato de CEP, UF brasileira, datas ISO reais, fim não anterior ao início, duração inteira não negativa, dia de vencimento entre 1 e 31 quando informado, parcelas inteiras positivas quando informadas e valor maior que zero. A UI não é a fronteira de confiança.

## Template `next_contract_v1`

O template contém 17 seções: partes; objeto; escopo/entregáveis; vigência; valor/pagamento; obrigações da contratada; obrigações do contratante; aprovação/revisões; propriedade intelectual; imagem/portfólio; confidencialidade; LGPD; rescisão; inadimplemento; disposições gerais; foro; assinaturas.

As cláusulas são código versionado e não usam `InvokeLLM`, OpenAI, Base44 IA ou Central IA. Alterações jurídicas futuras devem criar outro renderer completo (`next_contract_v2`) e preservar o renderer v1 enquanto houver snapshots v1.

Regras condicionais:

- tráfego pago e audiovisual só aparecem quando o Catálogo estruturado os inclui;
- quantidade de revisões não é criada; usa `Catalogo.ajustes` ou texto genérico;
- uso de portfólio reflete autorizado, não autorizado ou texto personalizado;
- propriedade intelectual distingue materiais do cliente, elementos preexistentes, licenças de terceiros, editáveis/fontes e a opção cadastrada;
- renovação automática só aparece quando `regra_renovacao = automatica`;
- multa e juros não recebem percentuais arbitrários.

## Snapshot, emissão e reprodução

`ContratoDocumento` guarda, sem Blob/PDF:

- `contrato_id`, `cliente_id`, número do contrato;
- `document_version` derivada de uma chave idempotente da tentativa e `template_version`;
- data e responsável pela emissão;
- snapshots da contratada, contratante, escopo, financeiro, vigência e opções;
- SHA-256 do JSON canônico;
- status `rascunho`, `emitido`, `substituido` ou `cancelado`.

A prévia é dinâmica e não persiste snapshot. A emissão valida e cria um snapshot; versões emitidas anteriores são marcadas como `substituido`, sem alterar seu conteúdo. “Gerar nova versão” cria outro registro. Visualização, download e impressão de uma versão emitida sempre usam o snapshot daquela versão, mesmo após mudanças em Cliente, Catálogo, Contrato ou Configurações.

Não há upload automático do PDF: o documento é reconstruído deterministicamente do snapshot. O hash cobre somente os campos imutáveis do snapshot canônico, não os bytes rasterizados do PDF nem o status mutável. Antes de abrir ou baixar, o backend recalcula o hash; a lista marca versões inválidas e a recuperação falha fechada.

O registro compartilhado em `base44/shared/contract-template-registry.ts` é a fonte única das versões suportadas. Cada versão preservada tem renderer próprio; snapshots com versão desconhecida não são renderizados.

## Fonte financeira do contrato

Depois de salvo, o `Contrato` é a fonte única para cobranças: tipo e valor, condição de pagamento, parcelas, início, duração e dia de vencimento. Mudanças posteriores em preço, tipo ou regra financeira do `Catalogo` não alteram o cronograma nem sua chave estável. Os fluxos de criação do contrato, ciclo mensal e diálogo de cobranças usam o mesmo builder.

Somente três condições estruturadas são automáticas: mensalidades pelo prazo, pagamento integral e parcelas mensais iguais. Texto personalizado ou condições com marcos sem datas estruturadas, como 50/50 na aprovação/conclusão, retornam revisão manual e não criam `Financeiro`. Contratos legados incompletos e registros financeiros existentes são preservados; esta correção não arquiva nem remove excedentes automaticamente.

## Numeração

Códigos legados continuam aceitos. Novos contratos usam `CTR-AAAA-XXXXXXXX`, com token aleatório, sem `count()`, `max + 1` ou dependência de concorrência. O ID técnico Base44 permanece separado do código de apresentação.

## UI e PDF

O detalhe do contrato oferece:

- Gerar prévia;
- Emitir contrato;
- Visualizar contrato emitido;
- Gerar nova versão;
- Baixar PDF e Imprimir PDF no diálogo de prévia.

O PDF reutiliza `pdfDownload.js`: A4, Blob único para preview/download/impressão, sanitização de HTML, espera de fontes, margens, rodapé com páginas, blocos preferenciais, quebra de conteúdo longo, tabelas e cabeçalho de tabela repetido. A identidade é sóbria, com wordmark e paleta magenta, roxa e ciano.

Na v1, o wordmark textual `NEXT.` é o ativo reproduzível registrado no snapshot. `logo_url` não é incorporada nem buscada pelo renderer; assim, indisponibilidade ou mutação de uma URL externa não altera documentos históricos. Uma futura estratégia de imagem exige novo ativo imutável e nova versão de template.

## Permissões e segurança

- ADMIN com módulo `contratos`: prévia, emissão e nova versão, além das operações de leitura.
- ADMIN com módulo `configuracoes`: edição dos dados jurídicos.
- COMERCIAL: a matriz atual não concede `contratos`; não foi ampliada.
- PRODUÇÃO: não acessa contrato, snapshot, valor ou condições financeiras.
- LEITURA com módulo `contratos`: lista, abre, baixa e imprime versões históricas; não gera prévia nem emite.

`manageContractDocument` reconsulta sessão e `UsuarioAcesso`, falha para suspenso/revogado, não aceita `client_id` do frontend e valida `Contrato → Cliente` ao gerar. Ao recuperar uma versão histórica, exige `documento.contrato_id = contrato.id`; o `cliente_id` histórico vem do snapshot e não é comparado ao cliente atual. O gateway de mutações impede trocar o cliente de um contrato que já tenha documento emitido/substituído. IDs de outro contrato continuam negados. CPF/CNPJ e endereço não vão para query string ou logs.

A emissão recebe uma chave idempotente mantida pelo frontend durante retries. O documento nasce `rascunho`, os dois eventos obrigatórios são reconciliados por documento/ação e só então passa a `emitido`; falha retorna HTTP 202 e orientação explícita para retomar a mesma tentativa. Um lock local serializa concorrência na mesma instância. Como Base44 não oferece unicidade/transação declarada para `document_version`, a garantia entre instâncias depende de uma restrição única futura no backend da plataforma; essa limitação residual deve ser testada em homologação.

### Ameaças consideradas

- troca de `cliente_id` após emissão: bloqueada no gateway; histórico usa o vínculo do documento;
- IDOR por `contractId`/`documentId`: vínculo com o contrato é reconsultado antes do conteúdo;
- adulteração de snapshot ou versão de template: hash recalculado e versão consultada no registro;
- retry, timeout e clique duplo: chave idempotente, estado pendente e auditoria reconciliável;
- logo remoto mutável/indisponível: renderer v1 usa somente wordmark versionado;
- inferência financeira pelo Catálogo ou texto livre: builder usa o Contrato e falha para revisão manual;
- logs sensíveis: eventos continuam restritos a metadados mínimos.

O MCP, o agente determinístico e a Central IA não receberam `ContratoDocumento` nem `AppConfig` jurídico. O PDF e seus snapshots não são enviados à IA.

## Auditoria específica

O fluxo grava eventos específicos, sem descrever a auditoria do sistema como universal:

- `contract_preview_generated`;
- `contract_issued`;
- `contract_version_created`;
- `contract_pdf_downloaded`;
- `contract_generation_blocked`;
- `contract_company_settings_updated`.

Os eventos contêm IDs, template, ator, timestamp, resultado e código de erro sanitizado. Não contêm PDF/base64, CPF/CNPJ, endereço, valor, cláusulas ou o texto integral do contrato. `contract_pdf_saved_to_drive` existe no enum para evolução futura, mas não é emitido nesta versão.

## Drive

O fluxo existente salva roteiros em `Cliente → ano → ciclo → 01_ROTEIROS`. Ele exige ciclo e atualiza `ConversaIA`/`PecaConteudo`; não é apropriado para contratos. O Drive não é obrigatório e não foi reestruturado. “Salvar no Drive” permanece pendente até existir uma pasta contratual aprovada e um gateway específico com a mesma validação de vínculos.

## Testes e homologação

Cobertura automatizada prevista/executada nesta entrega:

- PF e PJ completos; documentos/endereço/contratada/pagamento/escopo ausentes;
- serviço único, lista longa, quantidades e escopo customizado;
- valor mensal/total, parcelas, vencimento e moeda pt-BR;
- vigência e renovação explícita;
- portfólio nas três opções e propriedade intelectual;
- emissão, mudança de Cliente/Catálogo, reprodução antiga e nova versão;
- ADMIN emite; LEITURA acessa histórico; COMERCIAL, PRODUÇÃO, suspenso e revogado são negados conforme a matriz; ID direto/arbitrário é negado;
- auditoria de emissão, bloqueio e download sem payload sensível;
- emissão idempotente, retry de auditoria, concorrência local, integridade e troca histórica de cliente;
- cronograma mensal/integral/parcelado, arredondamento em centavos, Catálogo mutado e contrato legado/manual;
- template, HTML escapado, wordmark offline, estrutura v1, tabela longa, 2/5 páginas e assinatura próxima à quebra.

Antes de produção:

1. revisar integralmente `next_contract_v1` com assessoria jurídica;
2. publicar schemas e Function primeiro em homologação;
3. cadastrar dados jurídicos fictícios de homologação;
4. testar contas separadas ADMIN, COMERCIAL, PRODUÇÃO, LEITURA, suspensa e revogada;
5. emitir somente contratos sintéticos, alterar Cliente/Catálogo e comparar hashes/versões;
6. inspecionar PDFs de 2 e 5 páginas, textos e tabelas longas e assinaturas;
7. confirmar RLS e service role no ambiente Base44 real;
8. só então cadastrar os dados reais e obter aprovação jurídica formal.

Nenhum cliente real, documento fiscal real, Drive real, publicação, commit ou push faz parte desta implementação.
