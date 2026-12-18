# Área segura do app administrativo nativo

A revisão de produção 76836d8 já define deslocamento para o Sonner
(com pelo menos 64 px no mobile ou modo instalado) e posiciona o
painel do sino abaixo da barra do app. O HTML empacotado do app
administrativo, contudo, não usa a mesma opção de viewport que o
HTML legado. No Safari o modo automático pode já afastar o conteúdo
da área de recorte; a diferença de código não comprova sobreposição
naquele iPhone.

O candidato usa viewport-fit=cover no HTML administrativo nativo
com compensação explícita para a barra, as margens do app e o painel
rolável do sino. Os toasts preservam o piso de 64 px e usam a área
medida quando o inset superior exige mais. Os ajustes novos são
limitados ao shell administrativo. Não altera a tela de login, a
autenticação ou o portal do cliente, nem ativa ou muda Push.

O worker nativo permanece restrito a /os/ e não intercepta
requisições. A posição dos alertas de sistema emitidos pelo iOS não
é controlada pelo CSS do aplicativo. O equivalente legado não passa
a ser registrado pelo aplicativo nativo.

Referência: [WebKit, viewport e áreas seguras](https://webkit.org/blog/7929/designing-websites-for-iphone-x/).

Este candidato precisa de aceitação em iPhone físico: abrir o app
instalado pela Tela de Início, acionar um toast não sensível, abrir e
rolar o sino e verificar leitura/fechamento em retrato e paisagem.
Comparar também no Safari comum. Teste automatizado de layout com
insets controlados não substitui a Dynamic Island real.

No Chromium local, os estilos do build nativo foram verificados com
insets sintéticos: topo de 95 px (toast em 111 px e sino abaixo da
barra); inset zero (toast em 64 px); e paisagem com recortes de
59/45 px e 21 px no rodapé (margens do painel 71/57 px e lista
rolável contida no viewport). O teste não mediu um aparelho real.
