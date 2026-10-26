import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { NEXT_OS_WORDMARK } from "@/lib/next-os-brand-assets";

const sections = {
  privacy: [
    ["1. Quem somos e objetivo", "O Next OS é uma plataforma da Next Flowss para gestão de clientes, projetos, tarefas, contratos, entregáveis, financeiro e integrações. Esta política explica como dados pessoais e informações conectadas são utilizados no funcionamento do serviço."],
    ["2. Quais informações tratamos", "Podemos tratar nome, e-mail, dados de acesso e perfil, dados fornecidos por empresas e seus usuários, registros de atividades, documentos, arquivos, agenda, informações comerciais e financeiras inseridas na plataforma, além de dados técnicos necessários à segurança e à operação."],
    ["3. Para quais finalidades", "Usamos essas informações para autenticar usuários, prestar as funcionalidades contratadas, organizar fluxos de trabalho, armazenar e sincronizar entregáveis, oferecer suporte, prevenir uso indevido, cumprir obrigações legais e manter a segurança da plataforma. Recursos de inteligência artificial podem processar informações enviadas pelo usuário para executar a tarefa solicitada."],
    ["4. Integração com Google", "Quando o administrador de uma empresa autoriza a integração, o Next OS solicita permissões específicas do Google Drive para ver, criar, alterar e excluir arquivos usados com o aplicativo e do Google Agenda para consultar a lista de calendários e criar ou editar eventos. O acesso é utilizado exclusivamente para as funcionalidades autorizadas pela empresa e seus usuários, não para publicidade direcionada. Cada empresa mantém sua própria autorização. Não vendemos dados obtidos das APIs do Google nem usamos esses dados para treinar modelos gerais de inteligência artificial."],
    ["5. Compartilhamento e prestadores", "Informações podem ser processadas por fornecedores de infraestrutura, autenticação, armazenamento, pagamentos, comunicação e recursos de IA estritamente para fornecer o serviço, conforme as configurações e os serviços utilizados. Compartilhamos informações quando houver autorização, necessidade operacional ou obrigação legal. O acesso dentro do Next OS depende de permissões e do vínculo com a empresa."],
    ["6. Segurança e credenciais", "Adotamos controles de acesso e mecanismos técnicos para proteger as informações, incluindo a proteção de credenciais de integração. Nenhum serviço digital é isento de riscos. Usuários devem proteger suas senhas, contas conectadas e dispositivos."],
    ["7. Retenção e exclusão", "Mantemos informações pelo tempo necessário à prestação do serviço, ao cumprimento de obrigações legais e à defesa de direitos, observadas as possibilidades técnicas e contratuais. A desconexão do Google interrompe novos acessos pela integração, mas não exclui automaticamente os arquivos armazenados na conta Google do titular. Solicitações de acesso, correção ou exclusão podem ser encaminhadas pelo canal de contato indicado abaixo."],
    ["8. Seus direitos e escolhas", "Conforme a legislação aplicável, titulares podem solicitar confirmação de tratamento, acesso, correção, informação sobre compartilhamento, eliminação ou outras providências previstas na LGPD. A autorização do Google pode ser revogada nas configurações da conta Google, além de ser desconectada no Next OS por administradores autorizados."],
    ["9. Contato e atualizações", "Para dúvidas e solicitações de privacidade, utilize a página de contato da Next Flowss. Esta política poderá ser atualizada para refletir mudanças legais, técnicas ou operacionais; a versão vigente ficará disponível neste endereço."],
  ],
  terms: [
    ["1. Aceitação", "Ao acessar ou utilizar o Next OS, o usuário declara que conhece estes Termos de Serviço e que utilizará a plataforma de acordo com a legislação aplicável, os contratos firmados e as permissões de seu perfil."],
    ["2. O serviço", "O Next OS disponibiliza funcionalidades de gestão de clientes, propostas, contratos, projetos, ciclos, tarefas, arquivos, entregáveis, financeiro, inteligência artificial e integrações, conforme o plano contratado e a disponibilidade de recursos."],
    ["3. Contas, empresas e permissões", "Cada empresa é responsável por seus usuários, dados cadastrados, permissões e uso autorizado. Administradores controlam o vínculo das contas externas da respectiva empresa. O usuário não deve acessar dados de terceiros sem autorização nem tentar contornar controles de segurança."],
    ["4. Conexões com terceiros", "Integrações com Google Drive, Google Agenda e outros serviços dependem da autorização do titular e das regras de cada provedor. O Google pode limitar, suspender ou revogar permissões. A empresa pode solicitar desconexão por meio de seus administradores. Serviços externos podem estar sujeitos aos próprios termos e políticas."],
    ["5. Conteúdo e responsabilidade", "A empresa usuária conserva a responsabilidade pela legalidade, precisão e direitos sobre os arquivos, conteúdos, dados pessoais e instruções que insere ou compartilha. O Next OS não substitui avaliação profissional, especialmente nas áreas jurídica, financeira e contábil. Respostas geradas por IA devem ser conferidas antes de seu uso."],
    ["6. Contratação e pagamentos", "Planos, valores, implantação, limites, renovação e cancelamento seguem as condições apresentadas na contratação e no instrumento comercial aplicável. Alterações de preço ou de escopo devem seguir as condições contratadas e os avisos pertinentes."],
    ["7. Uso adequado e segurança", "É proibido usar a plataforma para atividades ilícitas, acesso indevido, envio de conteúdo malicioso, violação de direitos ou tentativa de comprometer outros usuários, empresas ou provedores. Medidas de proteção podem ser adotadas em caso de abuso ou risco à segurança."],
    ["8. Disponibilidade e mudanças", "Buscamos manter a plataforma operacional, mas falhas de rede, manutenção e indisponibilidade de provedores externos podem afetar recursos específicos. Mudanças relevantes no serviço ou nestes termos serão comunicadas pelos canais adequados."],
    ["9. Privacidade e suporte", "O tratamento de dados pessoais segue nossa Política de Privacidade. Para dúvidas, direitos dos titulares ou suporte sobre estes termos, utilize a página oficial de contato da Next Flowss."],
  ],
};

export default function NextOSLegal({ type = "privacy" }) {
  const isPrivacy = type === "privacy";
  const heading = isPrivacy ? "Política de Privacidade" : "Termos de Serviço";
  const items = sections[type] || sections.privacy;
  return (
    <main className="min-h-screen bg-[#050505] text-white">
      <header className="border-b border-white/10 bg-[#080808]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5 px-5 py-5 sm:px-8">
          <Link to="/next-os" aria-label="Página do Next OS"><img src={NEXT_OS_WORDMARK} alt="Next OS" className="h-8 max-w-[160px] object-contain object-left" /></Link>
          <Link to="/next-os" className="inline-flex items-center gap-2 text-sm text-white/70 hover:text-white"><ArrowLeft className="h-4 w-4" /> Voltar ao Next OS</Link>
        </div>
      </header>
      <article className="mx-auto max-w-4xl px-5 pb-20 pt-14 sm:px-8 sm:pt-20">
        <div className="inline-flex items-center gap-2 rounded-full border border-next-cyan/25 bg-next-cyan/5 px-3 py-1.5 text-xs font-semibold text-next-cyan"><ShieldCheck className="h-4 w-4" /> Next OS · Documento público</div>
        <h1 className="mt-6 text-4xl font-black tracking-tight sm:text-5xl">{heading}</h1>
        <p className="mt-4 text-sm text-white/55">Última atualização: 26 de outubro de 2026.</p>
        <p className="mt-6 max-w-3xl text-base leading-8 text-white/70">Este documento é aplicável ao Next OS, disponibilizado em nextflowss.com, e às funcionalidades oferecidas aos usuários e empresas clientes.</p>
        <div className="mt-12 space-y-9">
          {items.map(([title, description]) => (
            <section key={title} className="border-t border-white/10 pt-7">
              <h2 className="text-xl font-bold tracking-tight text-white">{title}</h2>
              <p className="mt-3 text-sm leading-8 text-white/65 sm:text-base">{description}</p>
            </section>
          ))}
        </div>
        <div className="mt-12 rounded-2xl border border-white/10 bg-white/[.035] p-6">
          <h2 className="font-bold">Dúvidas ou solicitações</h2>
          <p className="mt-2 text-sm leading-7 text-white/65">Entre em contato pelo canal público da Next Flowss.</p>
          <Link to="/contato" className="mt-4 inline-flex text-sm font-bold text-next-cyan underline underline-offset-4">Abrir página de contato</Link>
        </div>
      </article>
      <footer className="border-t border-white/10 px-5 py-7 text-center text-xs text-white/50">
        <nav className="flex flex-wrap justify-center gap-x-6 gap-y-3">
          <Link to="/next-os">Next OS</Link><Link to="/next-os/privacidade">Política de Privacidade</Link><Link to="/next-os/termos">Termos de Serviço</Link>
        </nav>
      </footer>
    </main>
  );
}
