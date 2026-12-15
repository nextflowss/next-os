# Sessão do portal no candidato nativo

O login validado pelo PIN emite um identificador aleatório por navegador. O PostgreSQL
guarda apenas o hash do identificador, o vínculo com o link, a versão do PIN e a validade
de até 15 minutos. Cada leitura revalida a elegibilidade e a versão do PIN.
O logout apaga a sessão no servidor antes de confirmar a saída no navegador.
Isso não altera sessões administrativas nem encerra as outras sessões do cliente.
Sessões vencidas perdem acesso imediatamente. A remoção física dos registros vencidos
deve ser executada por uma rotina de retenção, fora do caminho de login.

Instalações isoladas novas usam o schema inicial. Para uma instalação persistente
anterior, usar a atualização aditiva documentada abaixo, nunca o schema inicial.
Antes da produção, configurar e validar a rotina periódica de limpeza,
verificar paridade das operações do portal e realizar homologação independente na VPS.
Nenhuma alteração no Base44, no código do login administrativo ou em PIN real.

## Atualização aditiva de uma prévia persistente

Após backup restaurável e confirmação do banco, aplicar `portal-session-upgrade.sql`
**uma vez** como proprietário do schema, apenas se a tabela ainda não existir. Não
reexecutar `portal-schema.sql` nem os seeds. A tabela é aditiva; nenhum link, PIN,
arquivo, contrato ou comprovante precisa ser reemitido para aplicar o SQL.
Antes de apontar o runtime novo, conceder somente `SELECT, INSERT, DELETE` na tabela
nova à role de portal existente e testar novo login, refresh e logout. Cookies da versão
anterior exigem novo login. Se o runtime novo falhar, manter a tabela, desabilitar a
exposição do portal e validar rollback isolado; não voltar a aceitar cookies antigos
sem tratar sua invalidação.

A etapa opcional `portal-session-retention.sql` instala uma função separada. Conceder
somente `USAGE` no schema e `EXECUTE` na função à role de retenção, sem acesso direto
a tabelas. Cada chamada remove até 250 sessões realmente expiradas e retorna apenas o
total. Rodar de forma periódica após aprovação, com controle de timeout e conta dedicada.
Esse SQL não agenda nem inicia nada. Não executar nenhum destes passos em produção
antes da reconciliação, da homologação e do go-live aprovado.
