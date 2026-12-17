# Mensalidade do Next OS: política de acesso para QA

A oferta tem uma única mensalidade recorrente no Stripe, sem uma segunda
linha de implantação ou manutenção. O Checkout atual coleta forma de
pagamento e inicia sete dias gratuitos; o Stripe emite a primeira mensalidade
ao término do teste. Não confundir essa assinatura de software com cobranças
dos contratos dos clientes nem com operação/manutenção do sistema.

O avaliador isolado não é um gate de produção. Para acoplá-lo, um serviço
interno precisa listar todas as faturas aplicáveis do cliente e da assinatura
Stripe vinculados ao workspace, validar conta, ambiente, moeda, preço e período,
e consultar os objetos Stripe no servidor. Um retorno do Checkout, estado
informado pelo cliente ou webhook isolado não comprova pagamento. Uma
confirmação positiva precisa vincular o pagamento efetivo à fatura e linha
recorrente que concedem o período. Fatura inicial de valor zero não concede
período depois do teste. Não reutilizar essa regra para outras faturas.

Para cada débito, usar o vencimento Stripe ou, sem vencimento, a primeira
tentativa comprovada de cobrança, com timestamp da fonte Stripe verificada.
Nem o horário de entrega do webhook nem uma nova tentativa podem reiniciar
o prazo. Persistir por assinatura e por fatura o primeiro marco com menor
valor em transação (com idempotência e CAS); a fatura pendente mais antiga
governa a tolerância de sete dias. Não usar ausência de evento, relógio local
de processamento ou dados paginados/incompletos como prova.

O bloqueio comercial não deve apagar faturas, dados, usuários ou ACLs, nem
interromper acesso ao canal autenticado de regularização. O avaliador prevê
que um bloqueio já aplicado permanece até o serviço confirmar período pago
vigente e ausência de outros saldos aplicáveis. Limpar exclusivamente uma
suspensão de cobrança e revalidar de forma atômica; nunca levantar bloqueio
de risco, cancelamento ou revogação administrativa. Autorizar o workspace,
sessões, mutações, portal e filas continua sendo uma etapa explícita de
integração e homologação. Nada roda em produção por este patch.
