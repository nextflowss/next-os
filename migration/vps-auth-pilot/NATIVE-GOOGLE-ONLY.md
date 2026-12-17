# Login Google-only (Next OS nativo)

A configuração privada `googleOnly: true` é opt-in (ausente ou falsa
preserva o modo anterior). Valide o cliente OAuth Google de staff e compile
o bundle nativo de `/entrar` antes de ligar. A inicialização falha sem o
provedor e sem o marcador do bundle compatível.

Nesse modo, o servidor recusa `/pilot/staff/login` antes de ler corpo,
acessar o limitador ou consultar o banco. Também recusa os assets da
interface antiga de senha. A página de entrada anuncia o modo no HTML
`no-store` e não renderiza e-mail/senha mesmo se a consulta de opções
do Google falhar. Convite, callback OIDC, logout, sessão já existente,
portal/PIN, Stripe e OAuth do Drive não são alterados.

Implantar/ativar, reconciliar sessões antigas se houver, validar Google real
e autorizar operações do principal são processos independentes. Nenhuma
conta, ambiente ou sessão real foi ativada, alterada ou validada neste patch.
