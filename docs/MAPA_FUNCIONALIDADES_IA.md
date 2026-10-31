# Mapa de funcionalidades de IA

| Funcionalidade | Página/componente | Function/operação | Provedor | Áudio | PDF/histórico |
| --- | --- | --- | --- | --- | --- |
| Central IA | `OSCentralIA` | `nextosAI/central_operacional` | AI Gateway → OpenAI própria | previsto | relatório e ConversaIA/MensagemIA |
| Propostas IA | `OSPropostas` | `nextosAI/gerar_proposta` | AI Gateway → OpenAI própria | previsto | proposta e ConversaIA/MensagemIA |
| Organizar briefing | `OrganizarBriefingIAModal` | `nextosAI/organizar_briefing` | AI Gateway → OpenAI própria | previsto | sem PDF |
| Revisar tarefa | `RevisarTarefaIAModal` | `nextosAI/revisar_tarefa` | AI Gateway → OpenAI própria | previsto | sem PDF |
| Gerar conteúdo | `GerarConteudoIAModal` | `nextosAI/gerar_conteudo` | AI Gateway → OpenAI própria | previsto | sem PDF |
| Resumo do dia | `ResumoDiaIAModal` | `nextosAI/resumo_dia` | AI Gateway → OpenAI própria | previsto | sem PDF |
| Assistente de roteiros | `RoteiroIAChat` | `nextosAI/gerar_roteiro` e `reescrever_roteiro` | AI Gateway → OpenAI própria | previsto | PDFs e ConversaIA/MensagemIA |
| Transcrição | componentes de texto | `transcribeAudio` | OpenAI própria | sim | não persiste áudio |
| Registro IA | `OSRegistroIA` | entidade `RegistroIA` | histórico de execução | não | separado de `EventoSistema` |
| EventoSistema | services/commands auditados | entidade append-only | auditoria operacional | não | não contém prompts ou respostas integrais |

## Motor unificado

Todas as operações de geração passam por um único AI Gateway no backend. O provedor atual é OpenAI, enquanto Central, Propostas, Roteiros e operações auxiliares mantêm configurações independentes de modelo. O frontend não escolhe provedor, modelo ou credencial.

Configuração do backend:

- `OPENAI_API_KEY`: credencial protegida do provedor atual.
- `NEXTOS_AI_PROVIDER`: provedor do Gateway; padrão atual `openai`.
- `NEXTOS_AI_MODEL`: modelo padrão compartilhado; o fallback do código é `gpt-6.1-sol`.
- `NEXTOS_AI_CENTRAL_MODEL`, `NEXTOS_AI_PROPOSTAS_MODEL`, `NEXTOS_AI_ROTEIROS_MODEL` e `NEXTOS_AI_OPERACIONAL_MODEL`: substituições opcionais por agente.
- `OPENAI_ROTEIRO_MODEL`: compatibilidade temporária para a configuração legada de Roteiros.
- `OPENAI_TRANSCRIPTION_MODEL`: transcrição de áudio, que permanece em função própria.

Trocar o provedor futuramente exige adicionar outro adaptador no Gateway; os componentes, contratos do frontend, agentes e regras de permissão permanecem inalterados.

Testes necessários: autenticação negada, allowlist, payload, timeout, roteamento de modelo por agente, resposta estruturada, provedor não suportado, MIME/tamanho de áudio, ausência de Secrets, PDF sem nova aba e separação visual entre `RegistroIA` e `EventoSistema`.
