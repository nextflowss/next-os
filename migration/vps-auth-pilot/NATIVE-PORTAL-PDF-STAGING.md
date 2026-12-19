# Preparar um PDF Cliente sem conceder acesso

O operador de homologação usa `stageReviewedClientPdf` somente numa área isolada e privada. Este fluxo não tem integração com o HTTP público, não emite PIN/convite, não ativa/revoga links, não grava em `approved_client_pdf_version` e não executa ações do Drive.

1. Selecione o objeto Cliente e confira o vínculo empresa/cliente/escopo/geração, a versão e o SHA-256 dos bytes originais. Não aceite objeto de Produção, objeto disputado entre origens nem arquivo apenas sinalizado como aprovado.
2. Em ambiente restrito, confronte a versão e os bytes com o comprovante de aprovação específica. Produza o JSON revisado `{reviewedSource,approval}`, com os mesmos campos de escopo, provedor, audiência, versão, fingerprint e SHA-256 dos bytes. O aceite leva adicionalmente `decision: "approved"`, `method: "verified_exact_pdf"` e `evidenceSha256` (SHA do comprovante). Não registre documentos, referências sensíveis ou comprovantes no Git.
3. Confirme e fixe externamente o SHA-256 desse JSON após a revisão. Não calcule um hash a partir de um JSON não revisado e o passe como se fosse confirmação. Isso é uma indicação de confiança do operador, não uma assinatura digital da pessoa que aprovou. O hash de link da prova deve corresponder ao namespace planejado; não emita acessos para preencher esse campo.
4. No banco de QA segregado, aplique `native-portal-pdf-staging.sql` explicitamente e use uma conexão exclusiva, nunca a conta do runtime. Chame `stageReviewedClientPdf({db,proofBytes,expectedProofSha256,pdfBytes})`. O resultado devolve manifesto, bytes verificados e identificador de um candidato sem permissão. Armazene, se necessário, em cofre privado separado do volume servido pelo portal.
5. Revise como operação independente qualquer promoção futura: autorização atual, canal privado, link novo, revisão exata do PDF, janela, isolamento e rollback. Não reutilize credenciais revogadas e não copie o manifesto de QA para o runtime.

## Prova isolada

Checkpoint `312f189` como base, PostgreSQL 16.16 real de processo único e objetos sintéticos: 38 verificações HTTP/SQL, incluindo escrita idempotente e seis intenções inválidas, acesso recusado ao objeto não publicado, versão não listada e ausência de acesso SQL do papel de runtime. Além disso: 8 regressões do leitor, 16 cenários de aceite e 5 de inventário. Não envolve Traefik real, provedores, credenciais, VPS, PDFs/aceites reais nem emissão de convite.

## Promoção offline de uma versão cliente

`promoteReviewedClientPdf` não cria link, não entrega PIN e não altera
autorizações do runtime. Não a inclua em handlers, em MCP nem no ambiente
do cliente. Use uma conta operacional aprovada e segregada, não
`nextos_app_portal`. Primeiro valide o fluxo em um banco descartável.

Em uma segunda revisão independente, confira o candidato do staging, o
SHA-256 de sua prova original, a entrada do manifesto na área de entrega
privada, o link elegível atual e sua versão do PIN. Não use a versão do
PIN como credencial; nunca leia ou divulgue o PIN. Fixe externamente o
SHA-256 da revisão privada (como no staging) sem inferir aprovação a
partir do depósito, da data do upload ou do próprio JSON. Use o instante
de aprovação explícito e uma versão UUID inédita; a revisão não estende
a janela nem ressuscita links expirados ou revogados.

Passe `{candidateId,proofSha256,objectId,versionId,pinVersion,approvedAt}`
como bytes UTF-8 em `promotionBytes`, com SHA-256 independente em
`expectedPromotionSha256`. `approvedAt` exige ISO UTC canônico com
milissegundos. Forneça a entrada do manifesto privado em `entry` e
`readPrivatePdf` de `openPrivatePortalPdfStore` como `readVaultPdf`.
Nenhum comprovante ou entrada privada deve ir ao Git.

O operador precisa ter criado o schema opcional de versões e o staging,
sem dar acesso à tabela staging ao runtime. A transação valida a
identidade exata dos bytes, serializa com as alterações do link/PIN e só
registra a versão na empresa, cliente e escopo exatos que já estavam
elegíveis. Um retry exato só confirma a mesma aprovação não revogada;
nunca atualiza um registro anterior. Para reversão, desabilite a opção
de versões ou revogue a versão pelo processo administrativo auditado;
não apague fatos contratuais, staging ou histórico. A decisão de
disponibilização pelo domínio e a entrega ao cliente permanecem separadas.

## Contagem de bloqueios, sem alterações

Para conferir um candidato específico sem promover a versão, um operador
privado pode chamar `preflightReviewedClientPdfPromotion` no mesmo módulo
da promoção. Passe as mesmas entradas da promoção e também o nome exato
do banco autorizado em `expectedDatabase`; use um papel segregado de
somente leitura, com acesso restrito às projeções e evidências necessárias.
A validação do arquivo usa o mesmo leitor do cofre privado, mas roda
sem locks de linha e em uma transação somente leitura, sempre encerrada
com rollback.

O resultado contém apenas um estado: `candidate_matches` (candidato
correspondente neste instante), `already_recorded` (mesma aprovação
vigente já registrada) ou `blocked` (registro, escopo ou janela não
coincidem, ou existe conflito). Nenhum desses estados concede autorização;
o retorno sempre inclui `authorizesPromotion: false`. Erros de prova,
cofre ou ambiente devem ser tratados como bloqueio. Mudanças posteriores
no PIN, no link ou no documento exigem nova conferência e não dispensam
a revalidação atômica no momento de uma eventual promoção autorizada.

### Inventário agregado

Use `run-native-portal-pdf-readiness.mjs` com o Node e o pacote `pg`
já disponíveis no runtime nativo, um socket PostgreSQL local e um papel
de leitura explicitamente aprovado para as projeções. Defina
`PGHOST` (diretório protegido do socket), `PGDATABASE` e `PGUSER` no
ambiente existente e use o provisionamento privado de autenticação do
operador. Nunca inclua senha ou caminho de documentos em um ticket:

```sh
node migration/vps-auth-pilot/run-native-portal-pdf-readiness.mjs [diretorio-privado-do-cofre]
```

Sem argumento, as contagens SQL são úteis, mas nenhum byte é verificado.
Com o cofre, o comando cruza a elegibilidade no snapshot somente leitura,
o escopo exato da versão, o manifesto e os bytes com o leitor nativo. Não
imprime IDs, caminhos, dados, chaves nem arquivos. `eligible: null` indica
projeção indisponível, não zero. A amostragem é limitada e
`scanIncomplete` impede confundir amostra com cobertura total.
`sampleWithStagedMetadata` só conta vínculos de staging da amostra,
não comprova o aceite original nem autoriza uma promoção. Não equivale a
ativação no domínio, autorização de escrita ou teste pelo cliente.
