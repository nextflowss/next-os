# Clientes / CRM — primeiro recorte independente

Base: 35abd2bd638b3d937c5f53d79ffaaf46d2a38745; branch exclusiva deploy/nextos-prod-isolado.
Escopo: somente leitura de resumo de clientes, sem importar dados reais, habilitar
perfis, alterar o Base44, DNS, VPS ou aplicação React principal. Manter a
migração separada do EVIDA-7 e usar exclusivamente nextflowss.com para produção.

- API opt-in /api/v1/staff/clients: exige HTTPS, sessão da equipe válida, vínculo
  ativo e grant explícito de Clientes, distinto do de Projetos. A leitura é
  limitada a 30 registros por página e empresa, sem CPF/CNPJ, contatos, endereço,
  representante ou observações. O nome é dado pessoal e continua protegido.
- A auditoria usa a trilha existente de acesso, com referências pseudonimizadas;
  não inclui o conteúdo dos registros. Se a auditoria falhar, a resposta é 503.
- A prévia de permissões reutiliza getEffectiveModules do sistema original,
  e mantém os candidatos desabilitados. Não cria usuários nem concede grants.
- Schema separado de resumo, sem contato, com role de consulta segregada.
- Testes unitários e smoke de PostgreSQL 16/HTTPS unificado ampliados.
  CI da branch, sem credenciais de produção e sem acesso à VPS, distinto
  do workflow de funções Base44. Resultado deve ser consultado no Actions.

Ainda falta importar a projeção real reconciliada, validar as permissões
originais em produção, integrar UI e fluxos de edição/Drive/automação, testar
navegador desktop/mobile e completar os demais módulos, OAuth e LGPD.
O candidato continua com /health/ready retornando 503 por projeto: não é
a aplicação completa. NO-GO para publicar ou apontar o DNS. Reversão:
reverter apenas este commit na branch; nenhum banco real foi alterado.
