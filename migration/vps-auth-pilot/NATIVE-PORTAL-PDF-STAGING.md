# Preparar um PDF Cliente sem conceder acesso

O operador de homologação usa `stageReviewedClientPdf` somente numa área isolada e privada. Este fluxo não tem integração com o HTTP público, não emite PIN/convite, não ativa/revoga links, não grava em `approved_client_pdf_version` e não executa ações do Drive.

1. Selecione o objeto Cliente e confira o vínculo empresa/cliente/escopo/geração, a versão e o SHA-256 dos bytes originais. Não aceite objeto de Produção, objeto disputado entre origens nem arquivo apenas sinalizado como aprovado.
2. Em ambiente restrito, confronte a versão e os bytes com o comprovante de aprovação específica. Produza o JSON revisado `{reviewedSource,approval}`, com os mesmos campos de escopo, provedor, audiência, versão, fingerprint e SHA-256 dos bytes. O aceite leva adicionalmente `decision: "approved"`, `method: "verified_exact_pdf"` e `evidenceSha256` (SHA do comprovante). Não registre documentos, referências sensíveis ou comprovantes no Git.
3. Confirme e fixe externamente o SHA-256 desse JSON após a revisão. Não calcule um hash a partir de um JSON não revisado e o passe como se fosse confirmação. Isso é uma indicação de confiança do operador, não uma assinatura digital da pessoa que aprovou. O hash de link da prova deve corresponder ao namespace planejado; não emita acessos para preencher esse campo.
4. No banco de QA segregado, aplique `native-portal-pdf-staging.sql` explicitamente e use uma conexão exclusiva, nunca a conta do runtime. Chame `stageReviewedClientPdf({db,proofBytes,expectedProofSha256,pdfBytes})`. O resultado devolve manifesto, bytes verificados e identificador de um candidato sem permissão. Armazene, se necessário, em cofre privado separado do volume servido pelo portal.
5. Revise como operação independente qualquer promoção futura: autorização atual, canal privado, link novo, revisão exata do PDF, janela, isolamento e rollback. Não reutilize credenciais revogadas e não copie o manifesto de QA para o runtime.

## Prova isolada

Checkpoint `312f189` como base, PostgreSQL 16.16 real de processo único e objetos sintéticos: 38 verificações HTTP/SQL, incluindo escrita idempotente e seis intenções inválidas, acesso recusado ao objeto não publicado, versão não listada e ausência de acesso SQL do papel de runtime. Além disso: 8 regressões do leitor, 16 cenários de aceite e 5 de inventário. Não envolve Traefik real, provedores, credenciais, VPS, PDFs/aceites reais nem emissão de convite.
