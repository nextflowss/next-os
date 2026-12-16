# Next OS | prova de recuperação do artefato cifrado | 16/12/2026

A imagem usada no teste foi extraída do pacote de 455.959.543 bytes, SHA-256 `b8a99fb32c7fee6267cd1d660515aef13e124aca9ea2abe60c90dd76d461084e`, previamente conferido como idêntico à cópia no Windows. O teste usou a cópia local, com os mesmos bytes, na VPS. Não simulou a perda integral da VPS nem a recuperação em um segundo servidor.

- O titular inseriu a própria frase somente no prompt sem eco do terminal. A imagem recuperada abriu como LUKS e foi montada em somente leitura, sem alterar a imagem original. Não foi necessário alterar nenhum slot ou a frase.
- Os manifests SHA-256 dos checkpoints foram conferidos. **11 PDFs** (6 de Cliente, 5 de Produção) retornaram com os hashes esperados.
- Um PostgreSQL 16 descartável, sem rede, recebeu papéis/grants e ambos os dumps sem escrever nos bancos originais: **35.693 registros históricos**, **386 registros operacionais**, **17 clientes** e **15 papéis técnicos** (12 do aplicativo e 3 dos workers) com os atributos de isolamento testados. A prova não executou autenticação de usuários, operações de negócio ou chamadas dos workers.
- A instância descartável, a montagem da cópia, o mapeamento e a imagem temporária foram encerrados. A aplicação e o PostgreSQL privados originais permaneceram ativos. A cópia em Windows e o pacote original foram preservados.
- O keyslot emitiu aviso de pressão de memória, mas abriu com sucesso. Em outro host, prever memória suficiente durante a abertura; não enfraquecer a criptografia como contorno.

**SDA:** recuperação do artefato verificada de forma isolada. A publicação pública continua fora deste teste. Nenhum DNS, Traefik, usuário, fila ou provedor foi alterado.
