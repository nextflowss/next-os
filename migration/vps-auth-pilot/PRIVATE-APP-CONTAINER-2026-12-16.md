# Next OS | projeto Docker próprio na VPS | 16/12/2026

**Alteração:** somente a execução da aplicação privada. Sem mudanças no código de negócio, nas tabelas, nos usuários, nas integrações ou no DNS.

| Componente | Execução confirmada |
| --- | --- |
| Aplicação web e API | Contêiner `nextos-private-app`, projeto Docker Compose `nextos-private` |
| PostgreSQL 16 | Contêiner existente `nextos-private-db`, rede desativada e volume cifrado preservado |
| Inicialização da aplicação | `nextos-private-app-container.service` habilitado; inicia o projeto Compose depois do banco e só com o volume cifrado disponível |
| Execução antiga | `nextos-private.service` desativado, unidade preservada como reversão |

## Evidência
- Imagem montada localmente, sem downloads no build, a partir da revisão de aplicação já homologada `4ded000e288f85171ed594dffd369ddb93cfd7d4` e da base Node fixada por digest. O pacote roda como usuário dedicado não root, sem capacidades adicionais, com raiz somente leitura e sem acesso ao socket do Docker. As credenciais entram somente em execução, por uma montagem temporária somente leitura; não fazem parte da imagem. O banco é acessado pelo seu socket Unix/SCRAM.
- O contêiner preserva a rede do host para o endereço local já homologado: escuta só em `127.0.0.1:18447`, sem publicar portas Docker, sem conexão com projetos Compose de outras aplicações e sem expor PostgreSQL. Isso isola o processo e as montagens, não cria um namespace de rede distinto. Nenhuma rota pública foi adicionada.
- Antes da troca, o contêiner de prova passou no `--check` com os 12 acessos segregados do PostgreSQL. Depois da troca, confirmou-se HTTPS estrito em `/entrar` 200 e `/health/live` 200, contêiner saudável e retorno após reinício controlado somente da unidade nova. `/health/ready` permanece 503, como bloqueio explícito de publicação.
- Os tempos de início dos serviços já existentes de Dgustinha, Next Studio, Traefik e dos bancos Next OS comparados antes/depois não mudaram. Nenhum desses contêineres foi reiniciado. A VPS inteira não foi reiniciada; o desbloqueio do volume cifrado continua necessário se o host reiniciar e o volume estiver fechado.

## Reversão
Usar somente as unidades do aplicativo: desativar/parar `nextos-private-app-container.service` e habilitar/iniciar `nextos-private.service`, nessa ordem. Confirmar que não ficaram dois processos disputando o mesmo endereço e repetir HTTPS local estrito. O banco e o volume permanecem intactos; não apagar contêineres, dados ou backups. A receita Docker, Compose, unidade nova e a configuração da unidade anterior foram preservadas no checkpoint cifrado desta troca. Não há alteração de DNS ou Traefik a reverter.
