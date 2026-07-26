# Mapa de funcionalidades de IA

| Funcionalidade | Página/componente | Function/operação | Provedor | Áudio | PDF/histórico |
| --- | --- | --- | --- | --- | --- |
| Central IA | `OSCentralIA` | `nextosAI/central_operacional` | InvokeLLM Base44 | previsto | relatório e ConversaIA/MensagemIA |
| Propostas IA | `OSPropostas` | `nextosAI/gerar_proposta` | InvokeLLM Base44 | previsto | proposta e ConversaIA/MensagemIA |
| Organizar briefing | `OrganizarBriefingIAModal` | `nextosAI/organizar_briefing` | InvokeLLM Base44 | previsto | sem PDF |
| Revisar tarefa | `RevisarTarefaIAModal` | `nextosAI/revisar_tarefa` | InvokeLLM Base44 | previsto | sem PDF |
| Gerar conteúdo | `GerarConteudoIAModal` | `nextosAI/gerar_conteudo` | InvokeLLM Base44 | previsto | sem PDF |
| Resumo do dia | `ResumoDiaIAModal` | `nextosAI/resumo_dia` | InvokeLLM Base44 | previsto | sem PDF |
| Assistente de roteiros | `RoteiroIAChat` | `nextosAI/gerar_roteiro` e `reescrever_roteiro` | OpenAI própria | previsto | PDFs e ConversaIA/MensagemIA |
| Transcrição | componentes de texto | `transcribeAudio` | OpenAI própria | sim | não persiste áudio |
| Registro IA | `OSRegistroIA` | entidade `RegistroIA` | histórico de execução | não | separado de `EventoSistema` |
| EventoSistema | services/commands auditados | entidade append-only | auditoria operacional | não | não contém prompts ou respostas integrais |

Testes necessários: autenticação negada, allowlist, payload, timeout, resposta estruturada, MIME/tamanho de áudio, ausência de Secrets, PDF sem nova aba e separação visual entre `RegistroIA` e `EventoSistema`.
