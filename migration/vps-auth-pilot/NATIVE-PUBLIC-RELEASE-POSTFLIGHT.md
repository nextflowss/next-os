# Verificação pública após publicação ou rollback

Use este comando manual junto do checklist de publicação; ele não altera o
Traefik, DNS, Docker, banco, credenciais nem os controles de prontidão.
Somente consulta HTTPS público em `www.nextflowss.com` e não segue
redirecionamentos ou autentica usuários.

1. No **artefato aprovado** e fora da instância pública, obtenha a revisão
   Git e calcule o SHA-256 dos arquivos JS e CSS referenciados pelo
   `original-ui/dist/index.html`. Crie um manifesto local:
   `{"commit":"<40 hex>","readiness":"closed","assets":[{"path":"/nextos-ui/assets/<name>.js","sha256":"<64 hex>"},{"path":"/nextos-ui/assets/<name>.css","sha256":"<64 hex>"}]}`.
   Não derive os hashes de URLs já publicadas: isso aprovaria também um
   artefato incorreto ou obsoleto. Não coloque segredos no manifesto.
2. Execute `node migration/vps-auth-pilot/native-public-release-postflight.mjs MANIFEST.json`.
   Saída 0 = rotas previstas e bytes conferidos. Saída 1 = pelo menos uma
   checagem falhou: investigue a rota, CDN ou origem antes de concluir ou
   tente o rollback já aprovado conforme a janela e o procedimento
   operacional. Saída 2 = entrada inválida; não tente publicar com base nela.
3. Compare **separadamente** o digest e o rótulo da imagem ativa no servidor,
   mantenha a evidência de restauração, e homologue operações autenticadas
   com as contas autorizadas. O campo `commitExpected` é a revisão do manifesto,
   não uma identificação remota do commit pelo site.

Use `closed` apenas para um lote parcial aprovado em que 404 externo (rota
não exposta) ou o JSON nativo 503 (servidor não pronto) é o resultado esperado. Nenhum dos
dois comprova prontidão. Use `ready` somente quando a prontidão pública
fizer parte do contrato aprovado e seu endpoint deva retornar HTTP 200 com JSON nativo `{"status":"ready"}` e `Cache-Control: no-store`.
A ferramenta não troca a expectativa quando observa um resultado inesperado.

Teste local: `node --test migration/vps-auth-pilot/native-public-release-postflight.test.mjs`.
