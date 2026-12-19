# Prévia comercial no runtime privado

EVIDA-7 / SDA — baseline `9b1aad6`: na VPS `/next-os` era 404 com
o Sandbox desligado; a superfície comercial só era ligada com o
manipulador de checkout. `/health/ready` retornava 503.

Configure `salesPreview: true` apenas no candidato privado de migração
e apenas com o build comercial nativo presente em `sales-ui/dist`;
o launcher falha se os artefatos obrigatórios não estiverem presentes.
A opção permanece desligada por padrão e não pode coexistir com
`salesSandbox`. O bundle mantém o catálogo nativo, sinaliza a prévia
e desativa a coleta do formulário. Ativação, checkout e webhooks não
são expostos nesse modo. Não altera contratos, entidades, usuários,
schema, Stripe, proxy ou DNS.

Após empacotar o build existente com a configuração Vite comercial,
execute o `--check` do serviço e valide pela conexão privada HTTPS:
`/next-os` e assets 200, `/health/ready` 503, ativação/checkout/webhook
indisponíveis, login/portal sem regressão. Rollback: desative a opção
ou retorne à imagem e à configuração anteriores. Não publicar esta
prévia: ainda faltam os gates do runtime completo e dos provedores reais.
