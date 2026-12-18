# Retirada HTTPS do convite cifrado — candidato privado

O endpoint exato `POST /auth/first-access/envelope` faz apenas a entrega do
envelope cifrado. Não inicia OAuth, não aprova acesso, não emite convites e
não habilita contas. O código não monta a rota nem altera a prontidão.
Não coloque códigos, identificadores, recibos ou links de uso único em
URLs, mensagens ou logs do proxy.

A composição exige um autorizador confiável. Ele deve autenticar a sessão
por um canal privado já aprovado, revalidar titular, identidade e empresa
revisados, expiração e o vínculo do dispositivo, e resolver a capacidade
de leitura pelo papel restrito daquele destinatário, nunca de parâmetros,
cookies não verificados ou cabeçalhos fornecidos por um cliente. O
recibo e a chave são vinculados por esse autorizador; o PostgreSQL limita
a retirada ao próprio destinatário e consome o pacote uma vez.
Pedidos têm corpo vazio, origem HTTPS exata, cookie da sessão e navegação de
mesma origem; um cabeçalho Authorization não substitui a sessão. O cookie
é necessário, mas só o autorizador decide se ele é válido.
A configuração privada escolhe exatamente um dos hosts oficiais,
`https://nextflowss.com` ou `https://www.nextflowss.com`. Não há
redirecionamento, proxy que reescreva Origin, confiança em cabeçalhos
encaminhados nem credenciais compartilhadas entre as duas origens.
Falhas de sessão, identidade, formato, integridade estrutural ou prazo
não devolvem conteúdo. Confirmação de integridade criptográfica é feita
no dispositivo antes de passar o convite ao resgate.

Antes de montar: certifique-se de que a sessão tem provedor e audiência
esperados, que a superfície não está acessível sem a política privada e
que a capacidade da pessoa não pode buscar outro destinatário, mesmo sob
repetição, revogação ou nova conexão. Homologue um destinatário real com
sua participação expressa, no mesmo navegador em que o retorno HTTPS
registrado no Google já foi validado. Não degrade para entrega em chat,
e-mail aberto, terminal gravado ou acesso direto público ao banco.

`withPrivateStaffRecipientBootstrap` pode receber, além do autorizador de
bootstrap, um `authorizeEnvelopeRecipient` explicitamente separado. Os dois
trechos ficam presos à mesma origem de configuração; sem a capacidade, a
rota fica fechada e não passa ao roteador comum. Esta composição continua
fora do runtime e não libera `firstAccess` no modo exclusivo de renovação
pública do principal.

Os testes rodam o limite HTTP e criptografia reais com capacidades
isoladas. A prova local em Chromium usa
`native-staff-browser-recipient-https-qa.mjs https://www.nextflowss.com`
(e também a origem raiz), com resolução em loopback e parceiro Google
simulado; não consulta o Google. Não estabelecem alcance HTTPS privado na VPS, OAuth real ou
permissão de publicação. Rollback: não montar ou retirar a rota e
revogar a aprovação nominal em caso de entrega ambígua, sem restaurar
ou duplicar a conta.
