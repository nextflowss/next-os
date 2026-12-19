# Revisão de elegibilidade operacional nativa (P2, somente candidato)

Base publicada: `4c22baa75cb7621dca18561fd3e137511907b046`. Esta entrega
não é importada pelo runtime, não amplia os escopos assinados e não cria
autorização permanente nem habilita gravações. Não muda tabelas, perfis,
planos, sessões, proxy, UI ou dados de produção. Reverter o commit remove
somente código e testes inativos.

| Operação já assinável | Papel nativo aceito | Módulo obrigatório no candidato |
| --- | --- | --- |
| Criar compromisso interno da Agenda | admin ou Produção autenticado | tarefas; leitura de Projeto vigente pelas permissões usuais |
| Alterar observação interna do Contrato | admin autenticado | contratos |

O avaliador exige vínculo explícito da empresa com o plano revisado; o
limite de módulos continua sendo a interseção da política existente com o
perfil e o plano. Mudança do plano pede nova revisão. Nenhuma diferença de
permissão para essas duas operações foi presumida entre Start, Business,
Pro, Pro Max ou Interno. Operações/planos desconhecidos são negados. Uma
identidade sem vínculo ativo, perfil suspenso/revogado/arquivado, módulo
ausente, empresa diferente ou gate geral aberto não é elegível.

## Uso e limites

- No candidato, forneça exclusivamente a revisão de empresa/plano e a
  chave pública verificadas em configuração protegida pelo deploy. Não
  aceite essas entradas, a prova nem a projeção canônica do HTTP/browser.
- A entrada do avaliador precisa vir de consulta canônica com sessão
  conferida: identidade, vínculo, empresa, perfil, valor separado de
  `read_ready`, gate da operação e digest SQL do perfil (`sha256` sobre o
  texto canônico do JSONB). Não calcule o digest a partir de JSON do browser.
  A assinatura existente e seu prazo continuam sendo verificados.
- Um resultado elegível não é um comprovante de gravação: não autentica
  a sessão, não valida projeto/cliente/contrato nem substitui os locks,
  privacidade, condicionais de negócio, recibos ou garantias transacionais.
  A futura integração precisa revalidar o escopo e todos os dados
  dependentes dentro da transação de cada operação. Trocar a empresa, o plano,
  o perfil ou a assinatura invalida o escopo antigo.
- Antes de ligar em qualquer runtime, validar a projeção exata dos perfis
  e dos módulos reais em cópia autorizada PostgreSQL 16, testar sessão
  revogada, concorrência e limites da Agenda/Contrato, e confirmar que a
  revisão não retira acessos já operantes nem libera outros por engano.

Teste local:
`node --test migration/vps-auth-pilot/native-operational-eligibility.test.mjs migration/vps-auth-pilot/native-operational-policy.test.mjs migration/vps-auth-pilot/native-contract-note-fence.test.mjs migration/vps-auth-pilot/native-staff-capacity.test.mjs`.
Os testes usam fixtures locais e o verificador de assinatura existente;
não substituem validação de sessão Google, VPS ou PostgreSQL real.

## Proteção aplicada no runtime: observação do contrato

A observação interna continua limitada às autorizações assinadas vigentes
ou à indicação nominal compatível. Ao ler ou alterar, a verificação SQL
compara o plano canônico usado para avaliar o perfil com o plano atual
da mesma empresa. A comparação é repetida no recibo e no UPDATE; se o
plano mudar antes de uma dessas etapas, o comando falha e a transação
não confirma recibo nem edição. O formato da autorização, o fingerprint
de repetição, o escopo do módulo e as permissões SQL permanecem iguais.
Isso não introduz a exigência de uma nova assinatura de plano por si
só nem conecta o avaliador de revisão independente ao runtime.
