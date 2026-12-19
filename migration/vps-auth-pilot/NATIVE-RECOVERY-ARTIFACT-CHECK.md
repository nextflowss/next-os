# Conferência offline do backup nativo por revisão

Após a cópia e **antes** de aceitar a recuperação, compare os arquivos
cifrados de cada destino com o manifesto aprovado. A ferramenta opera
somente sobre arquivos locais, sem rede, sem acessar o PostgreSQL e sem
pedir ou ler a frase de desbloqueio. Ela não modifica a versão publicada,
o volume/backup, o Docker nem o endpoint de prontidão.

1. No checkpoint de origem, após finalizar o pacote cifrado e identificar
   a revisão real, registre cada arquivo pelo nome simples, tamanho e
   SHA-256. Formato v1, com no máximo 32 arquivos:
   `{"version":1,"releaseCommit":"<git SHA completo>","files":[{"name":"backup.cipher","bytes":123,"sha256":"<64 hex>"}]}`.
   Guarde separadamente, no registro privado da recuperação, o SHA-256
   do **manifesto aprovado** e o commit. Não derive o hash esperado do
   manifesto recebido junto da cópia no destino. Não publique o manifesto.
2. No destino autorizado com POSIX e Node, use caminhos absolutos reais e
   execute `node migration/vps-auth-pilot/native-recovery-artifact-check.mjs <diretório-cópias> <manifesto.json> <sha256-do-manifesto-aprovado> <commit-completo>`.
   Não use atalhos, links ou volumes montados em outro caminho pelo agente.
   No Windows, execute em ambiente POSIX autorizado onde a cópia esteja
   disponível sem link, ou compare manualmente SHA-256/tamanho com a
   referência privada aprovada; a CLI não é compatível com Windows nativo.
3. Saída 0 e `bytesMatch: true` provam apenas os bytes comparados naquele
   local. Saída 1 mostra falha de cópia por posição do manifesto, sem
   imprimir nomes; saída 2 significa entrada ou leitura de referência
   inválida. Nunca substitua um backup existente ou desbloqueie o original
   como contorno dessa falha. Repita com a cópia correta e preserve a origem.
4. Para uma prova de perda da VPS, use **a própria cópia já retirada**,
   em uma máquina autorizada independente. Como em
   [16/12](OFFSITE-RESTORE-PROOF-2026-12-16.md), faça a abertura com o titular
   em prompt local sem eco, mantenha a imagem de origem em somente leitura
   e restaure apenas em PostgreSQL 16 descartável e sem rede. Compare
   inventário/contagens, hashes dos objetos, ACL/papéis, chaves de
   relacionamento e as rotinas de retomada. Arquive o resultado, os
   limites e a revisão em local privado; não registre segredos.
   A ferramenta retorna deliberadamente `restorationVerified: false`
   e `offsiteIndependenceVerified: false`. Não promova o gate público
   a partir deste relatório ou do teste local de 16/12.

Teste isolado: `node --test migration/vps-auth-pilot/native-recovery-artifact-check.test.mjs`.
