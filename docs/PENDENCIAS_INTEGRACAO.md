# Pendências de integração

Estas pendências impedem tratar a integração como pronta para dados reais:

- O MCP ainda usa fixtures locais; não consulta Base44.
- O agente operacional ainda usa dados fictícios e não executa ações.
- Falta um adaptador Base44 estritamente de leitura, com credencial mínima, filtros de arquivamento, paginação e sanitização equivalentes ao contrato atual.
- A integração OpenAI permanece exclusivamente nas Functions Base44; não há gateway Vercel ou backend externo previsto para este fluxo.
- A função de IA atual depende do plano e dos Secrets configurados na Base44, incluindo `OPENAI_API_KEY`.
- Os schemas e regras de RLS precisam ser publicados e validados em homologação antes de qualquer ampliação de escopo.

Também permanecem necessárias decisões sobre writer backend confiável, atomicidade/outbox, retenção/redaction de `EventoSistema` e cobertura das demais entidades. Até lá, o piloto de auditoria não deve ser apresentado como universal.
