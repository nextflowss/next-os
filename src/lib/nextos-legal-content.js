// Fonte publica dos textos legais do Next OS. Manter o HTML estatico sincronizado.
export const NEXTOS_LEGAL_SECTIONS = {
  "privacy": [
    [
      "1. Identificação do serviço e contato",
      [
        "O Next OS é uma plataforma de gestão oferecida pela Next Flowss no domínio nextflowss.com. Esta Política de Privacidade explica quais informações são tratadas para utilizar o Next OS e suas integrações, especialmente o Google Drive e o Google Agenda. A empresa contratante administra seus próprios usuários, clientes e permissões, enquanto a Next Flowss disponibiliza e opera a tecnologia conforme o contrato aplicável.",
        "Para dúvidas, solicitações de privacidade e exercício de direitos, acesse https://nextflowss.com/contato ou o WhatsApp de atendimento divulgado nessa página. Informe que a solicitação se refere ao Next OS e, quando aplicável, identifique a empresa à qual a conta pertence."
      ]
    ],
    [
      "2. Categorias de dados coletados",
      [
        "Dados de cadastro e autenticação: nome, e-mail, identificador do usuário, perfil de acesso, vínculo com a empresa e registros de acesso. Dados operacionais: clientes, tarefas, contratos, documentos, propostas, projetos, entregáveis, mídias, compromissos e informações financeiras cadastradas por usuários autorizados. Dados técnicos: registros necessários ao diagnóstico, à prevenção de abuso e à segurança, como horários de ações, erros e identificadores técnicos.",
        "Quando uma conta Google é conectada, a integração também obtém informações de identificação disponibilizadas pelo Google (por exemplo, identificador da conta, nome e e-mail), além de informações dos arquivos e calendários efetivamente envolvidos nas funcionalidades autorizadas."
      ]
    ],
    [
      "3. Permissões do Google solicitadas",
      [
        "O Next OS solicita as permissões openid, email e profile para reconhecer a conta conectada; https://www.googleapis.com/auth/drive.file para criar e gerenciar arquivos utilizados com o aplicativo; https://www.googleapis.com/auth/calendar.calendarlist.readonly para listar os calendários acessíveis; e https://www.googleapis.com/auth/calendar.events para criar, consultar, atualizar e remover eventos nos calendários autorizados, conforme as operações oferecidas pela plataforma.",
        "A permissão drive.file destina-se a arquivos criados ou utilizados com o Next OS, como pastas operacionais, roteiros, PDFs, arquivos de produção e entregáveis. Não solicitamos permissão geral para ler indiscriminadamente todo o conteúdo do Google Drive. O Google Agenda é opcional e funciona como integração de compromissos."
      ]
    ],
    [
      "4. Como o Next OS acessa os dados do Google",
      [
        "A conexão é iniciada por administrador autorizado da empresa, que escolhe uma conta Google e visualiza as permissões na tela oficial de consentimento do Google. Após a autorização, a plataforma utiliza as APIs do Google para executar as funções solicitadas e manter o vínculo técnico entre a empresa, seus arquivos e seu calendário.",
        "O acesso offline autoriza a renovação técnica de credenciais para que operações permitidas continuem funcionando sem exigir um novo login a cada solicitação. Isso não cria acesso ilimitado: o titular ou o Google pode revogar as permissões e, nesse caso, uma nova autorização poderá ser necessária. Cada empresa possui conexão própria; a conta de uma empresa não é usada automaticamente para atender outra."
      ]
    ],
    [
      "5. Finalidades específicas dos dados do Google",
      [
        "Google Drive: criar e organizar pastas, salvar versões de roteiros, PDFs e arquivos enviados, consultar informações de arquivos vinculados, atualizar ou substituir versões, produzir links de acesso e disponibilizar entregáveis a pessoas autorizadas pela própria empresa.",
        "Google Agenda: apresentar calendários disponíveis para seleção e sincronizar compromissos de trabalho do Next OS, como gravações, reuniões, visitas ou publicações, de acordo com a configuração da empresa. Dados de perfil Google são usados para identificar a conta conectada e exibir seu estado na área de configurações."
      ]
    ],
    [
      "6. Armazenamento e retenção de informações",
      [
        "O Next OS mantém, conforme a necessidade operacional, identificadores de pastas, arquivos e calendários, nomes, links, relações com clientes ou ciclos, status de sincronização, logs técnicos e os dados cadastrais do sistema. Arquivos guardados no Google Drive continuam sujeitos às regras de armazenamento e às permissões da própria conta Google.",
        "Credenciais de acesso da integração Google são protegidas e armazenadas no ambiente de servidor para realizar chamadas autorizadas. Os registros necessários à operação são mantidos durante a utilização da plataforma e posteriormente pelo período exigido para obrigações contratuais, legais, segurança e auditoria. Não definimos um prazo único para todos os documentos, pois existem obrigações e configurações distintas."
      ]
    ],
    [
      "7. Acesso pelos usuários e compartilhamento",
      [
        "Funcionários e colaboradores da empresa contratante acessam somente funções e informações liberadas por seus perfis. A empresa pode disponibilizar links de entregáveis a seus clientes por meio do Portal do Cliente e de canais escolhidos por seus administradores. O acesso de um cliente a um documento depende das permissões e do compartilhamento configurados.",
        "Provedores de infraestrutura e serviços técnicos podem tratar informações estritamente quando necessário para operar, proteger ou prestar funcionalidades contratadas. Dados obtidos das APIs do Google não são vendidos, disponibilizados a corretores de dados nem repassados para publicidade direcionada, criação de perfis de crédito ou outras finalidades incompatíveis com o uso autorizado."
      ]
    ],
    [
      "8. Uso limitado das informações do Google (Limited Use)",
      [
        "O uso e a transferência de informações recebidas das APIs do Google Workspace seguem a Google Workspace User Data and Developer Policy e seus requisitos de Limited Use. Utilizamos essas informações somente para oferecer ou melhorar recursos claros e visíveis do Next OS que foram autorizados pelo usuário.",
        "O acesso humano a conteúdo obtido do Google é limitado a situações autorizadas pelo titular para suporte específico, exigências legais, necessidades justificadas de segurança ou dados agregados e anonimizados para operações internas. Não utilizamos dados provenientes das APIs do Google para publicidade personalizada, venda de informações ou treinamento de modelos gerais de inteligência artificial. As mesmas restrições se aplicam às pessoas e prestadores envolvidos na operação."
      ]
    ],
    [
      "9. Inteligência artificial e dados externos",
      [
        "O Next OS oferece recursos de IA para produzir roteiros, propostas, análises e outros materiais. Informações encaminhadas a essas funcionalidades podem ser processadas por serviços técnicos necessários à execução da solicitação. Isso não altera as restrições de uso dos dados obtidos das APIs Google, que não podem ser reutilizados para treinamento de modelos gerais de IA ou finalidades não autorizadas.",
        "A empresa usuária deve avaliar os materiais que fornece ou compartilha e revisar resultados produzidos por IA antes de utilizá-los."
      ]
    ],
    [
      "10. Bases legais, segurança e controles",
      [
        "O tratamento ocorre conforme a finalidade e o contexto, incluindo execução de contratos, cumprimento de obrigações legais, proteção da segurança e outras bases legais aplicáveis previstas na LGPD. Aplicamos controles de autenticação, separação lógica de empresas, restrições de acesso por perfil e proteção de credenciais de integração.",
        "Nenhum sistema está totalmente livre de riscos. A empresa e os usuários devem proteger suas próprias contas, dispositivos, credenciais e compartilhamentos."
      ]
    ],
    [
      "11. Como revogar a integração do Google",
      [
        "O administrador pode acessar Next OS > Configurações > Google Workspace e desconectar a conta. Também é possível revogar o acesso do aplicativo na Conta do Google, na área de segurança e conexões de terceiros. Ao desconectar no Next OS, as credenciais de acesso e renovação armazenadas para aquela conexão deixam de ser utilizadas; a empresa poderá conectar uma conta novamente.",
        "Desconectar não elimina automaticamente arquivos já existentes no Google Drive, eventos anteriormente criados no Google Agenda ou registros operacionais do Next OS. A exclusão dessas informações pode exigir ações distintas no aplicativo e nos serviços do Google."
      ]
    ],
    [
      "12. Exclusão de dados e solicitações dos titulares",
      [
        "Para solicitar acesso, correção, informação sobre o tratamento, eliminação quando cabível ou outras medidas previstas na LGPD, entre em contato por https://nextflowss.com/contato, descrevendo a solicitação e a empresa correspondente. Podemos solicitar comprovação de identidade ou de autorização para proteger dados de terceiros.",
        "Exclusões observam obrigações legais, registros de segurança, contratos em vigor e eventuais retenções de backup. O usuário também pode gerenciar ou excluir arquivos e eventos diretamente em sua conta Google, respeitadas as permissões aplicáveis."
      ]
    ],
    [
      "13. Cookies, registros e terceiros",
      [
        "O serviço pode usar dados de sessão e mecanismos técnicos necessários à autenticação, segurança e funcionamento. Prestadores externos, incluindo Google, Base44, provedores de pagamento e serviços de IA quando utilizados, mantêm políticas próprias aplicáveis às suas plataformas.",
        "Não tratamos a autorização do Google como permissão para utilizar dados obtidos via APIs em campanhas de anúncios ou enriquecimento de perfis comerciais."
      ]
    ],
    [
      "14. Alterações desta política",
      [
        "Esta página pode ser atualizada em razão de alterações legais, novas funcionalidades ou mudanças na forma de tratamento. A versão pública exibirá a data da última atualização. Mudanças relevantes serão informadas pelos canais adequados."
      ]
    ]
  ],
  "terms": [
    [
      "1. Aceitação e identificação",
      [
        "O Next OS é disponibilizado pela Next Flowss. O acesso ou uso da plataforma pressupõe a leitura destes termos e o respeito à legislação, aos contratos e às políticas aplicáveis. Empresas usuárias administram seu próprio ambiente, seus dados e as autorizações concedidas aos colaboradores."
      ]
    ],
    [
      "2. Funcionalidades e disponibilidade",
      [
        "O Next OS reúne CRM, propostas, contratos, tarefas, projetos, produção, entregáveis, financeiro, automações, integrações e recursos de inteligência artificial, conforme o plano contratado. Funcionalidades dependem de internet e, quando aplicável, dos serviços de terceiros."
      ]
    ],
    [
      "3. Contas e permissões",
      [
        "O administrador da empresa é responsável pela gestão de seus usuários, papéis, credenciais e conexões externas. É proibido utilizar o sistema para acessar informações de outras empresas sem autorização, contornar políticas de segurança ou infringir direitos de terceiros."
      ]
    ],
    [
      "4. Google Drive, Agenda e autorizações",
      [
        "A integração Google exige consentimento do titular e está sujeita às permissões concedidas, às regras e à disponibilidade dos serviços Google. A conexão pode ser revogada a qualquer momento. A revogação pode interromper sincronizações e entregas que dependam do Google até a nova autorização de um administrador."
      ]
    ],
    [
      "5. Responsabilidade por conteúdos",
      [
        "Cada empresa deve ter direitos sobre dados, imagens, arquivos e demais materiais inseridos ou compartilhados no Next OS. A empresa responde pelas instruções que envia, pelo acesso que autoriza a seus clientes e pela conferência de materiais gerados por recursos de IA."
      ]
    ],
    [
      "6. Preços, contratação e teste gratuito",
      [
        "Mensalidades, limites, vigência e cancelamento seguem o plano, a página comercial e o contrato aplicável. A página comercial pode oferecer teste gratuito de 7 dias antes da primeira cobrança. Quando o teste exigir cadastro de cartão, a cobrança da mensalidade ocorre somente após o término do período, salvo cancelamento anterior. Direitos legais de cancelamento e reembolso aplicáveis permanecem preservados. O processamento de pagamentos pode ser realizado por fornecedor especializado, sujeito a regras próprias."
      ]
    ],
    [
      "7. Privacidade e segurança",
      [
        "O tratamento de dados pessoais segue a Política de Privacidade do Next OS. Usuários devem proteger seus acessos e agir de forma compatível com a LGPD e demais leis aplicáveis."
      ]
    ],
    [
      "8. Limitações e suporte",
      [
        "Manutenções, alterações de APIs, instabilidade de rede e falhas de provedores externos podem afetar partes do serviço. Questões de suporte podem ser encaminhadas à página oficial de contato da Next Flowss."
      ]
    ],
    [
      "9. Atualizações destes termos",
      [
        "Estes termos poderão ser atualizados para acompanhar mudanças legais, operacionais e contratuais. A versão publicada neste endereço será identificada com a data de atualização."
      ]
    ]
  ]
};
