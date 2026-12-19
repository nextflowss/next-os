# Agenda interna e observações contratuais: política operacional assinada

Candidato de QA, sem ativação. O runtime padrão continua fechado. Sob `operationalSignedPolicy: true`, o serviço usa duas credenciais systemd privadas de configuração: `operational-policy` (envelope JSON) e `operational-policy-public-key` (chave pública Ed25519 PEM). Nunca instale a chave privada da autoridade no servidor. Nunca aceite chave pelo envelope ou pela rede. A configuração assinada é mutuamente exclusiva com as indicações nominais de Agenda/Contrato.

O assinante independente revisa cada concessão: empresa, identidade Google já vinculada, perfil ativo, digest SHA-256 canônico do perfil operacional, papel atual e operação explícita. Envelope `{payload,signature}` codifica os dois elementos em base64url canônico. Assine em Ed25519 os bytes do prefixo de domínio `nextos.native-operational-policy.v1` seguido de NUL e do JSON UTF-8 compacto, sem espaços ou duplicação de chaves. Conteúdo: versão 1, origem HTTPS canônica, banco operacional esperado, início e expiração em segundos Unix, e até 40 concessões únicas. Uma política vale no máximo 30 dias; remoção ou expiração fecha as operações sem alterar registros. A assinatura não altera a ACL de sessão nem concede privilégios de PostgreSQL.

* `agenda.internal.create`: somente novo compromisso local, atribuído ao próprio perfil. O perfil Produção só alcança projetos ativos sob sua própria responsabilidade; o administrador continua sujeito às permissões e vínculos da empresa. O gate genérico Calendar continua fechado para este caminho. O prefixo `agenda-local:` preserva a separação técnica inclusive após revogação. Não cria tarefas, não edita/arquiva Agenda e não usa provedores.
* `contract.internal_note`: somente leitura/edição de observações, pelo administrador canônico. Contrato deve ser ativo/elegível segundo as regras do módulo e ligado a cliente não arquivado reconciliado da mesma empresa. Não altera condições, valores, status, cobrança, renovação nem documentos. O gate genérico de Contrato não é aberto.

Antes de ativar: conferir aprovações e escopos com os titulares, backup restaurável, imagem de teste com as flags existentes, homologação autenticada via Traefik no ambiente isolado, dois clientes PostgreSQL e revogação. A ausência de assinatura, validade, dados ou evidência não autoriza fallback; rollback remove a política e restaura o artefato anterior, sem apagar recibos.


## Concessões permanentes com revogação explícita (v2)

Mantenha a v1 até uma nova aprovação independente. Não prolongue nem converta uma assinatura anterior.
Para ativar, o titular confere cada concessão, mantém os mesmos campos e regras de escopo,
usa version 2 e expiresAt null, com startsAt em segundos Unix. O assinador externo usa o domínio
`nextos.native-operational-policy.v2` seguido de NUL e do JSON compacto em UTF-8.
Defina `standingPolicyDigest` nos settings protegidos com o SHA-256 hexadecimal minúsculo
dos bytes exatos do JSON aprovado, sem o prefixo. Exija operationalSignedPolicy e googleOnly.
O hash não pertence ao envelope. Troque configurações e envelope juntos em canário e reinicie.
Assinatura ou hash divergente impede o início. Desative a flag e remova o hash para revogar
o conjunto, reiniciando todas as réplicas. Para revogar uma concessão, substitua o conjunto
por outro assinado e atualizado. Preserve as verificações de perfil, empresa e vínculo por pedido.
Para reverter, restaure a imagem anterior e as configurações v1 sem o hash, respeitando o vencimento.
