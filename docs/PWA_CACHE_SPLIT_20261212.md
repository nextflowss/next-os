# Estabilização: cache a partir do PR #10

Baseline 3ee4291d. O worker antigo apagava caches de outros módulos na mesma origem e consultava fallback offline genérico. Esta fatia porta somente o cache do shell; preserva manifesto, escopos, sessão, pushes e URLs. Gateway e alterações globais de CI do #10 são uma revisão separada.

Aceite: manter caches de outros apps; usar rede primeiro; cachear/ler apenas rotas públicas exatas sem credenciais; não interceptar APIs, GETs com token, POSTs ou origens externas. Fora do laboratório, confirmar Safari/PWA instalado, navegação e push. Rollback: restaurar a implementação anterior por commit compensatório; não reativar uma versão que apaga caches indiscriminadamente sem revisão.
