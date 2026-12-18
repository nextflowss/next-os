# Next OS privado na VPS

Alvo: portal de homologação persistente, com PostgreSQL e exemplos fictícios. Ainda não é o Next OS em produção.
Pré-requisitos: imagens Node e PostgreSQL nos digests declarados no instalador, Docker e OpenSSL.
O PostgreSQL só entra na rede interna sem porta publicada. O portal usa uma segunda rede para publicar **somente** em 127.0.0.1:18443. Certificado local validado por confiança explícita no teste; não usar como certificado público. Sem Base44, alertas, WhatsApp, cliente real ou domínio.

Verificar no servidor com stage-smoke.mjs: saúde, página, negação sem credencial, PIN e três PDFs reais de exemplo. Repetir após reinício do processo.
Para parar o ambiente, identificar os dois containers com a label com.nextos.stage=true e parar somente nextos-staging-portal e nextos-staging-db. Não apagar o volume ou o backup para reverter acesso.
Para acesso remoto, preparar identidade e entrada privada separadas e HTTPS válido. O domínio público atual continua condicionado à paridade da equipe, site institucional, integrações, dados restaurados e verificação de rotas.
