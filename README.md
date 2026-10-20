# Next OS — desenvolvimento protegido contra regressões

> **SDA — PRIORIDADE EM TODA PROGRAMAÇÃO:** antes de criar, corrigir, otimizar, refatorar ou publicar, ler a [Skill SDA — Desenvolvimento Seguro](.agents/skills/sda-desenvolvimento-seguro/SKILL.md) e o [AGENTS.md](AGENTS.md). Preservar os fluxos operantes; mapear impactos e permissões; aplicar a menor mudança reversível; testar a correção e regressões; relatar GO/NO-GO e o status real de publicação. Pedidos somente de auditoria ou planejamento não autorizam alterações. Regras mais restritivas continuam válidas.


> **REGRA OBRIGATÓRIA PARA QUALQUER ALTERAÇÃO:** preservar todas as funcionalidades que já funcionam. Uma melhoria de velocidade, cache, requisições ou salvamento não autoriza remover automações, alterar regras de negócio ou confirmar sucesso antes de gravar no servidor.

**Skills de leitura obrigatória antes de editar:**
- [Proteção contra regressões](.agents/skills/nextos-protecao-regressoes/SKILL.md) — impacto, baseline, testes, GO/NO-GO, reversão e relatório.
- [Matriz de regressão](.agents/skills/nextos-protecao-regressoes/references/matriz-regressao.md) — tarefas, responsáveis, agenda, roteiros, entregáveis, upload, Drive, portal, rede e isolamento entre clientes.
- [Alteração segura](.agents/skills/nextos-alteracao-segura/SKILL.md) e [instruções aos agentes](AGENTS.md).

**Política de não regressão:** antes de implementar, identificar consumidores e efeitos colaterais, registrar linha de base e critérios de aceite, limitar o patch e prever reversão. Antes de liberar, validar testes dirigidos e dependências, lint, build, tipos, persistência após recarregar, erro/retry, clique duplicado e fluxo mobile quando aplicável. Nova regressão, erro de dados ou validação crítica não executada = **NÃO PUBLICAR**. Não ocultar falhas nem enfraquecer testes. Informar claramente os limites de verificação.

Esta instrução é obrigatória para agentes e colaboradores que trabalham neste repositório. O README e as Skills são regras operacionais; para bloquear tecnicamente deploys inseguros é necessário configurar controles adicionais de CI e revisão.

**Stack real:** o Next OS atual usa **React + Vite + Base44**, não Next.js. Por isso as regras estão no README da raiz do projeto existente, sem migrar framework nem alterar a aplicação.

---

**Welcome to your Base44 project**

**About**

View and Edit  your app on [Base44.com](http://Base44.com) 

This project contains everything you need to run your app locally.

**Edit the code in your local development environment**

Any change pushed to the repo will also be reflected in the Base44 Builder.

**Prerequisites:** 

1. Clone the repository using the project's Git URL 
2. Navigate to the project directory
3. Install dependencies: `npm install`
4. Create an `.env.local` file and set the right environment variables

```
VITE_BASE44_APP_ID=your_app_id
VITE_BASE44_APP_BASE_URL=your_backend_url

e.g.
VITE_BASE44_APP_ID=cbef744a8545c389ef439ea6
VITE_BASE44_APP_BASE_URL=https://my-to-do-list-81bfaad7.base44.app
```

Run the app: `npm run dev`

**Publish your changes**

Open [Base44.com](http://Base44.com) and click on Publish.

**Docs & Support**

Documentation: [https://docs.base44.com/Integrations/Using-GitHub](https://docs.base44.com/Integrations/Using-GitHub)

Support: [https://app.base44.com/support](https://app.base44.com/support)
