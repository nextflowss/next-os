# Next OS: piloto de autenticação independente
Base do diagnóstico: 852278897805e2418258a049c8b3c4d2af759415.

Este pacote não é chamado pelo frontend, não altera a Base44 e não deve ser
exposto à internet. Cobre apenas criação/verificação/revogação da sessão da
equipe e a consulta de vínculo com a empresa. O portal de clientes continua um
fluxo separado; seus PINs não estão neste pacote.

Contrato: `signIn` verifica uma identidade pré-provisionada; a sessão tem
validade absoluta de oito horas e o banco recebe somente seu hash. Cada consulta
valida a sessão, a versão da credencial e o vínculo ativo com a empresa
solicitada. A sessão antiga deixa de valer quando a credencial muda ou o acesso
é desativado. O papel devolvido não autoriza automaticamente nenhum módulo.

## Verificar
```sh
node --test migration/vps-auth-pilot/session.test.mjs
```
O teste injeta persistência de teste e verifica o contrato de parâmetros do
adaptador. Não comprova PostgreSQL real nem valida o login pelo navegador.
O SQL reserva um schema próprio e não importa dados nem cria usuários. Aplicar
apenas em banco descartável de homologação.

## Antes de conectar o aplicativo
1. Executar o SQL e o adaptador no PostgreSQL isolado, usando um papel não
   proprietário com privilégios nominais, e testar expiração, revogação e concorrência.
2. Definir provisionamento e recuperação verificados, sem reaproveitar segredos do
   Base44; mapear perfis, permissões por módulo e IDs originais sem promoção automática.
3. Criar a interface HTTPS e proteção de login (cookie HttpOnly/Secure, defesa
   contra CSRF, limitação distribuída de tentativas e trilha sem credenciais).
4. Homologar em duas empresas, pelo navegador, equipe e portal; prever reemissão
   controlada de PINs e links de clientes. Validar rollback antes de qualquer corte.

**NO-GO para produção.** Não há aplicação automática nem mudanças em `main`,
em serviços na VPS ou no domínio. Antes de merge, revisar também se o caminho de
migração aciona algum workflow de sincronização.

## Recorte HTTPS de homologação
Execute com Node 24 e OpenSSL: `node --test migration/vps-auth-pilot/*.test.mjs`.
Teste local vinculado a loopback, com certificado efêmero, memória e material fictício.
Verifica login e logout da equipe, isolamento de empresa, PIN reemitido invalidando a
sessão anterior, separação dos cookies de equipe/portal e leitura apenas do PDF
cliente no recorte. Não conecta o frontend, não usa dados reais, não valida os
arquivos do Drive e não executa o adaptador Node no PostgreSQL. O callback de limite
de tentativas e o repositório de arquivos/permissões ainda precisam de implementação
persistente antes de qualquer exposição. O piloto não é um serviço para deploy.

## Projeto avulso sem ciclo (piloto)
A concessão identifica explicitamente um ciclo ou um projeto, com empresa e cliente.
O tipo também entra no vínculo do PDF, na resolução de identidade e na assinatura
da sessão. Um projeto sem ciclo não recebe ciclo artificial. Somente PDF aprovado
do cliente é retornado; contrato, entrega e visibilidade do portal completo ainda
precisam de homologação. O piloto reaproveita a política do Next OS para derivar a janela ao preparar a concessão e aplica o dia local no PostgreSQL: mínimo de 30 dias para avulso, extensão pelo prazo do projeto ou contrato e recorrente apenas ativo. A projeção do estado contratual precisa ser sincronizada por uma operação transacional antes de uso em produção; nenhum sincronizador real é executado aqui.

O schema do laboratório é recriado no PostgreSQL descartável. Não aplicar este SQL
sobre dados existentes. Nenhum PIN ou link legado é importado pelo piloto.

## Leitura contratual (piloto, sem novo aceite)
Uma projeção somente de leitura liga um documento emitido à concessão autenticada
de um escopo. O comprovante existente só é localizado pela mesma identidade,
versão e hash de documento. O link de download fixa o ID da versão apresentada;
um ID de outro contrato, escopo ou versão substituída não é servido. O botão de
aceite não foi implementado deliberadamente. A aprovação nova exigirá verificação
atômica da versão vista, idempotência e trilha durável; o histórico inteiro
continua sendo preservado e reconciliado fora da projeção do portal.
O teste usa PDFs sintéticos, não comprova layout ou integridade de PDFs reais.
