# Sessão do portal no candidato nativo

O login validado pelo PIN emite um identificador aleatório por navegador. O PostgreSQL
guarda apenas o hash do identificador, o vínculo com o link, a versão do PIN e a validade
de até 15 minutos. Cada leitura revalida a elegibilidade e a versão do PIN.
O logout apaga a sessão no servidor antes de confirmar a saída no navegador.
Isso não altera sessões administrativas nem encerra as outras sessões do cliente.
Sessões vencidas perdem acesso imediatamente. A remoção física dos registros vencidos
deve ser executada por uma rotina de retenção, fora do caminho de login.

Aplicar somente a instalações isoladas novas nesta etapa. O schema e as permissões
fazem parte dos instaladores do candidato; não executar o instalador por cima de um banco
persistente existente. A atualização de uma prévia persistente requer migração de schema
apartada e aviso sobre novo login: cookies assinados de versões anteriores serão rejeitados.
Antes da produção, configurar e validar a rotina periódica de limpeza,
verificar paridade das operações do portal e realizar homologação independente na VPS.
Nenhuma alteração no Base44, no código do login administrativo ou em PIN real.
