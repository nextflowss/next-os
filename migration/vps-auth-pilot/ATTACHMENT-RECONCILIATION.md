# Inventário de roteiros e aceites antes da migração

A função `previewRoteiroAttachments` é uma classificação de evidências, sem I/O nem
escritas. Executar com exportação privada limitada a RoteiroGeracao e metadados dos
arquivos referenciados. Não versionar o inventário real, IDs, URLs ou conteúdo no Git.

- Dar prioridade à referência explícita de Produção. Ela permanece interna mesmo
  quando coincide com o campo genérico legado ou quando a ACL do Drive é ampla.
  Se outra geração usar a mesma referência como Cliente, segurar a associação
  conflitante. A referência exclusivamente genérica exige revisão, não liberação.
- Classificar o papel, escopo, aprovação de origem, ACL observada e metadados
  separadamente. Nenhuma linha do inventário concede acesso. A associação no nativo
  exige reconciliação de vínculo, aprovação da revisão, verificação dos bytes baixados
  contra o SHA-256 do provedor e concessão explícita no portal. Nunca promover ACL.
- `roteiroContentHash` no frontend histórico calcula SHA-256 dos dados JSON de
  versão, vídeos, papel, ciclo e marca. Não é o SHA-256 do arquivo PDF. Guardar ambos
  com nomes distintos; não confundir diferenças esperadas com corrupção.

Para contratos, a API antiga devolve o snapshot emitido e a evidência do aceite;
o download no navegador renderiza a partir desses dados. Guardar snapshots, versões,
vínculos e aceites originais imutáveis. Se um PDF separado não foi localizado ou
verificado, registrar isso; uma reprodução posterior do snapshot não é recuperação ou
verificação dos bytes originais. A paridade nativa exige homologação fora do inventário.

Para a revisão Cliente, não trate como evidência suficiente uma flag histórica
de aprovação, ACL pública ou um hash estrutural. Triagem requer evidência de
que o arquivo existe e não está na lixeira, origem inequívoca, fingerprint e
sequência coerente: PDF registrado antes ou no instante da aprovação, sem
revisão ou ajuste posterior. Mesmo quando esses requisitos são atendidos,
a aprovação da **versão exata**, os bytes imutáveis e a concessão no destino
ainda precisam ser provados separadamente. Um objeto disputado por mais de uma
geração/empresa/cliente/ciclo permanece retido, e as versões de Produção
continuam internas. Nenhum dado real, vínculo ou ACL é alterado pela triagem.
