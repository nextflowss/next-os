\# Next OS — Instruções para o Codex



\## Escopo



Este repositório pertence exclusivamente ao Next OS, sistema operacional da NEXT.



O sistema atende:



\- clientes e CRM;

\- propostas e contratos;

\- financeiro;

\- audiovisual;

\- marketing e tráfego pago;

\- design gráfico;

\- produção gráfica terceirizada;

\- sites, sistemas, aplicativos e automações;

\- cursos e treinamentos.



Não incluir engenharia civil ou Next Empreendimentos.



\## Regras



1\. Analisar o impacto antes de modificar código.

2\. Não excluir funcionalidades sem autorização.

3\. Não fazer grandes refatorações sem solicitação.

4\. Não alterar entidades Base44 sem analisar dependências.

5\. Não expor chaves, tokens ou arquivos de ambiente.

6\. Não instalar dependências sem justificar.

7\. Fazer alterações pequenas, testáveis e reversíveis.

8\. Informar todos os arquivos modificados.

9\. Executar build e lint depois das alterações.

10\. Não criar MCP ou agentes autônomos sem autorização.

11\. Preservar React, Vite e Base44 existentes.

12\. Não misturar este projeto com outros negócios da NEXT.



\## Validação



Executar quando aplicável:



```bash

npm run build

npm run lint

