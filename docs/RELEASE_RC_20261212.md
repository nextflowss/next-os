# Next OS — EVIDA-7 RC 2026-12-12.1

**Candidata técnica. Não homologada para produção. Ainda depende do Base44.**

Baseline: e7c5dfb82092bbce06d0990f6341c89b9ddf665a (PR #14), com 1.045 testes frontend e 568 testes backend distintos aprovados. Esta branch separa a candidata da produção; os únicos ajustes de aplicação são espaços finais em dois arquivos. O pacote contém o build sem configuração de produção, não um sistema standalone.

Validação da release: lint, typecheck, build, frontend/backend, MCP e agente locais, diff e verificação básica de segredos, manifesto e SHA256. A publicação só pode ser uma pre-release do GitHub. Não há merge em main, deploy Base44, alterações de dados ou DNS.

## Pendências
- Base44: última execução no laboratório bloqueada por falta de créditos; schemas de Contrato, ContratoAceiteEletronico e CycleShare ainda não homologados no ambiente.
- Validar as 24 telas autenticadas, dois tenants fictícios, persistência, baixa mista, estorno, retry, concorrência entre instâncias, integrações, backup e rollback real.
- Paginação integral, unicidade distribuída, trial/MRR, revogação de links externos e workflows por tipo de serviço.
- Migração VPS ainda não iniciada. Main preservada em 720f1ad8a93c4da09d1ce41f176af62aa762f32b.

GO para arquivo técnico no GitHub após CI; NO-GO para produção até cumprir os gates integrados.
