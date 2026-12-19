# Ingresso institucional nativo — montagem candidata desativada

O módulo ingress retorna null sem ativação explícita. Não altera nenhum
arquivo do Traefik, DNS, contêiner, TLS, Base44, runtime staff ou readiness.
Seu contrato só admite uma origem canônica, cinco páginas de leitura, duas
APIs exatas, dois logos e a classe restrita de ativos gerados. Não monte como
catch-all. Qualquer outra rota e métodos que não sejam GET/HEAD continuam sob
o dono existente. Não use prioridade global nem curinga de host.

## Preparar em rede isolada

1. Construa o bundle institucional da revisão aprovada. Segregue-o do painel,
   checkout e portal. Monte como somente leitura o bundle, lista revisada de
   origens, projeção exata e seu registro aprovado com sha256. Não forneça
   credenciais/banco/Google nem acesso a outras montagens ao candidato.
2. Injete o resultado de prepareInstitutionalCandidate em um listener HTTPS
   separado e privado. Revalide como o Traefik existente alcançará esse listener,
   sem tornar a porta pública. Em QA, mantenha o arquivo dinâmico fora do watch
   do proxy público. Verifique versão/configuração do Traefik e use um
   entrypoint QA acessível apenas pelo executor autorizado. Não mude o proxy
   compartilhado para o candidato se a instalação não cumprir esse limite.
3. Traduza institutionalIngressPlan para a configuração File HTTP:
   rule em http.routers; passHostHeader em http.services.*.loadBalancer;
   serverName/insecureSkipVerify em serversTransports; remoções nos mapas
   customRequestHeaders e customResponseHeaders do middleware Headers. Preserve
   TLS verificado (cadeia/CA/SNI do backend e certificado público separados).
   Use a prioridade apenas após inventariar os donos do hostname. Nunca use
   insecureSkipVerify para avançar.
4. Via DNS controlado do hostname original, verifique cinco páginas e suas
   APIs; os dois logos e ativos; absence de Cookie/Authorization no backend
   e Set-Cookie na resposta institucional; nenhum erro de TLS; nenhum loop.
   Confira de novo que /entrar, /os, /next-os, /portal, /acompanhar, /contato,
   /quiz, as quatro rotas legais, o callback Google e /health/ready continuam
   respondidos exclusivamente pelos seus donos já existentes. A aplicação
   segue 503 de propósito enquanto seus gates de produção não forem satisfeitos.
   O teste estático da expressão não equivale a teste real do proxy.
5. Preserve a reversão pelo desligamento do listener isolado e retirada somente
   do fragmento candidato. Para uma integração posterior, arquive a configuração
   efetiva anterior e seu digest; não faça swap de DNS/Traefik antes de aprovar
   dados, autorização, operação e reversão. Nenhum procedimento aqui libera
   automaticamente um cutover.

## Evidência da origem e o que ainda falta

Metadados lidos via conector Base44 sem invocar operações da URL pública:
1 empresa-plataforma ativa, 2 trabalhos visíveis/não arquivados, 6 registros de
mídia visíveis com vínculo aos casos (todos Instagram/video), 11 itens de
catálogo ativos/visíveis/não arquivados. Isso comprova flags e relações de origem,
não que um binário do backup seja byte por byte o publicado. A consulta pública
ao portfólio por busca não retornou página/cache verificável. Zero dos 10
binários de recuperação ficou individualmente comprovado. Nenhum URL, obra,
valor ou binário do cliente foi lido no teste; não use esses números como
projeção pronta. Omitir material não verificado; não reusar o handler Base44
publicPortfolio para obter a prova (ele pode atualizar mídias).

Falta uma evidência pública passiva de cada conteúdo que se pretende servir,
conferência de identidade de bytes quando reusar a cópia, revisão/assinatura
da projeção, montagem no candidato real e homologação Traefik/TLS. Contato,
quiz, checkout, pool/DB, integrações e readiness operacional não são deste lote.

Teste do módulo: node --test migration/vps-auth-pilot/native-institutional-ingress.test.mjs.

## Fragmento Traefik reproduzível para canário local

Use um processo Traefik separado, com o entrypoint **`nextos-institutional-qa`**
ligado exclusivamente a loopback (inclusive o listener institucional HTTPS
na mesma rede/namespace). Não reutilize o File provider observado pelo
proxy público. Monte a CA do **upstream de QA**, somente leitura, em
`/run/nextos-institutional-qa/root-ca.pem`; o certificado da conexão
navegador → Traefik continua separado. Com listener na porta de QA 52000:

```sh
node migration/vps-auth-pilot/native-institutional-traefik-qa.mjs \
  --isolated-qa www.nextflowss.com 52000 > /CAMINHO_ISOLADO/site-qa.toml
```

O fragmento usa o contrato de rotas existente, não define prioridade ou
resolver público e exige HTTPS verificado até o upstream. A porta precisa
ser alta (49152–65535), destino fixo em loopback. As rotas de conta,
checkout, portal e prontidão não são configuradas. A geração do TOML não
ativa serviços nem aprova qualquer projeção de dados. Não mover esse
arquivo para a configuração de produção. Para homologar o proxy real,
execute com a versão Traefik aprovada no canário, confira os donos das
rotas, ausência de credenciais no upstream e rejeição de CA incorreta.
