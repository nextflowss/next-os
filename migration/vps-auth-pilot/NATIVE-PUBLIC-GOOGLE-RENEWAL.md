# Login recorrente do Super Admin no domínio WWW

Este candidato acrescenta um modo explícito de login para a identidade que já concluiu a ativação privada. A entrada mostra apenas Entrar com Google em /entrar. Após validar assinatura, emissor, audiência, nonce e o retorno vinculado ao navegador, o servidor consulta o subject original e a concessão existente para escolher a sessão. Não usa correspondência pelo e-mail nem exibe distinção de papel na tela. Mantém o mesmo callback do Google, os cookies seguros e a sessão privilegiada de até 15 minutos; colaboradores preservam o login comum. O início do login só emite estado OAuth. O callback válido renova apenas a sessão e sua prova, nunca ativa identidade, aprova convite, altera perfil ou admite outro tenant.

## Controle de deploy

- Preservar o versionamento e o rollback do contêiner e da configuração atual. Não publicar este candidato como sistema homologado por causa de testes locais.
- A migração SQL aditiva deve ser testada em PG16 descartável. Ela não cria papéis nem concede privilégios. O modo é desligado por padrão.
- Após autorização operacional e gates, o modo do runtime exige publicPrincipalRenewal, platformPrincipal e googleOnly habilitados, bind local, TLS de www.nextflowss.com e credencial própria db-google_renewal do papel nextos_app_google_renewal. O identificador da concessão existente fica no credential store, não na URL, na imagem ou em log. Não compartilhar o papel de ativação privada com o serviço público.
- O papel precisa de acesso ao banco-alvo, uso de nextos_platform e EXECUTE apenas em issue_renewal_google_principal_session e is_renewal_google_principal. Nenhuma permissão a tabelas ou funções de ativação, nenhum papel herdado. Ausência, excesso de privilégio ou requisito incompatível impede o startup.
- O proxy deve encaminhar apenas o serviço que passou nos gates e nunca publicar /auth/platform/start/google, /auth/platform/verify, o pareamento ou a confirmação privada. Verificar a origem fixa, sessão limpa, rejeição de outra conta, logout, novo login com o mesmo titular sem repetir a ativação e ausência de regressão no login comum. Não alterar o DNS só para este teste.
- O controle de lançamento permanece inalterado. Se qualquer requisito de prontidão falhar, não promover. Para reverter, manter o serviço estável anterior e remover apenas o acesso do papel de renovação do candidato conforme o roteiro operacional. Não alterar a concessão existente nem os dados reais.

## Validação do candidato

Suite Node: adaptadores de principal, Google OAuth, mTLS privado, runtime, tela de login e prontidão.
QA PG16: native-platform-principal-renewal-pg16-single.py, só em cluster sintético descartável. Verifica ativação não consumida, login dentro e após a janela original, emissor e subject divergentes, isolamento entre empresas, renovação com privilégios originais, conta desabilitada, revogação e permissões fechadas por padrão. Nenhum desses testes comprova uma sessão pública do titular de produção.
