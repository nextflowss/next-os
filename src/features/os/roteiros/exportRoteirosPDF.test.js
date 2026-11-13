import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ previewPdfHtml: vi.fn(), buildPdfBlobFromHtml: vi.fn() }));
vi.mock("@/services/pdf/pdfDownload", () => ({ previewPdfHtml: mocks.previewPdfHtml, buildPdfBlobFromHtml: mocks.buildPdfBlobFromHtml }));

import { buildRoteiroPackagePdf, exportPDFCliente, normalizeRoteiroCaption, parseRoteirosFromText } from "./exportRoteirosPDF";

describe("exportRoteirosPDF", () => {
  beforeEach(() => {
    mocks.previewPdfHtml.mockReset();
    mocks.buildPdfBlobFromHtml.mockReset().mockResolvedValue(new Blob(["%PDF-1.7 teste"], { type: "application/pdf" }));
  });

  it("gera Cliente e Produção a partir do mesmo pacote sem abrir prévia", async () => {
    const text = `**Vídeo 1**\n**Título do vídeo:** Planejamento de outubro\n**Formato:** Reels\n**Gancho:** Gancho original\n**Take 1:**\n- Imagem: Cliente demonstrando o produto\n- Fala/narração: Fala: Este é o vídeo aprovado.\n**CTA final:** N/A`;
    const client = await buildRoteiroPackagePdf(text, "ZéphOnes", "Reels", { cycleName: "Outubro" }, "cliente");
    const production = await buildRoteiroPackagePdf(text, "ZéphOnes", "Reels", { cycleName: "Outubro" }, "producao");
    expect(client.fileRole).toBe("cliente");
    expect(production.fileRole).toBe("producao");
    expect(client.fileName).toContain("Cliente");
    expect(production.fileName).toContain("Producao");
    expect(mocks.buildPdfBlobFromHtml).toHaveBeenCalledTimes(2);
    expect(mocks.buildPdfBlobFromHtml.mock.calls[0][0].html).toContain("Cliente · Aprovação");
    expect(mocks.buildPdfBlobFromHtml.mock.calls[1][0].html).toContain("Equipe · Produção");
    expect(mocks.previewPdfHtml).not.toHaveBeenCalled();
  });

  it("aceita vídeo institucional sem CTA e preserva a decisão estratégica", () => {
    const text = `
**Vídeo 1**
**Título do vídeo:** Por que fazemos desse jeito
**Formato:** Reels
**Tipo de vídeo:** Institucional
**Etapa do funil:** Topo
**Necessidade de CTA:** Não — o objetivo é reforçar percepção de marca
**Papel no planejamento:** Posicionamento
**Duração alvo:** 30s
**Gancho:** Nem todo cuidado aparece no resultado final.
**Ideia central:** Mostrar o processo que sustenta a qualidade percebida.
**Conexão com o planejamento:** Reforça a forma como a marca quer ser lembrada.

**Take 1:**
- Função do take: Gancho
- Imagem: Bastidores da equipe
- Enquadramento: Plano médio
- Áudio: Fala
- Fala/narração: Fala: O resultado começa muito antes da entrega.
- Tempo: 8s

**Take 2:**
- Função do take: Fechamento natural
- Imagem: Equipe revisando o trabalho
- Enquadramento: Detalhe
- Áudio: Narração
- Fala/narração: Narração: É esse cuidado que a gente leva para cada projeto.
- Tempo: 18s

**CTA final:** N/A
`;

    const [video] = parseRoteirosFromText(text);
    expect(video.formato).toBe("Reels");
    expect(video.tipo_video).toBe("Institucional");
    expect(video.necessidade_cta).toContain("Não");
    expect(video.takes).toHaveLength(2);
    expect(video.cta).toBeNull();
  });

  it("normaliza hashtags da legenda para minúsculas e no máximo quatro", () => {
    const caption = normalizeRoteiroCaption(
      "Vai treinar com quem em dezembro? 💪\n\nChama sua dupla e vem falar com a equipe.\n\n#TopFit #ACADEMIA #SãoLuís #TREINO #PROMOCAO #TopFit",
    );

    expect(caption).toBe(
      "Vai treinar com quem em dezembro? 💪\n\nChama sua dupla e vem falar com a equipe.\n\n#topfit #academia #sãoluís #treino",
    );
  });

  it("leva hashtags separadas para dentro da legenda pronta do roteiro", () => {
    const text = `
**Vídeo 1**
**Título do vídeo:** Dezembro em dupla
**Formato:** Reels
**Gancho:** Vai treinar com quem?
**Ideia central:** Convite em dupla.
**Take 1:**
- Fala/narração: Vai treinar com quem?
**CTA final:** Fale com a equipe.
**Legenda para publicação:**
Vai treinar com quem em dezembro? 💪

O primeiro passo pode começar em dupla. Fale com a equipe.
**Hashtags:** #TopFit #ACADEMIA #TREINO #DEZEMBRO #EXTRA
**Versão resumida para o cliente:** Vídeo de conversão.
`;

    const [video] = parseRoteirosFromText(text);
    expect(video.legenda).toContain("Vai treinar com quem em dezembro? 💪");
    expect(video.legenda).toContain("#topfit #academia #treino #dezembro");
    expect(video.legenda).not.toContain("#extra");
    expect(video.hashtags).toBe("#topfit #academia #treino #dezembro");
  });

  it("PDF do cliente usa exatamente as falas dos takes e ignora uma segunda versão inventada", () => {
    const text = `
**Vídeo 1**
**Título do vídeo:** Roteiro direto
**Formato:** Reels
**Duração alvo:** 30s
**Gancho:** Começa assim.
**Ideia central:** Explicar sem duplicar.

**Take 1:**
- Fala/narração: Fala: Essa é a fala exata do primeiro take.

**Take 2:**
- Fala/narração: Fala: Essa é a fala exata do segundo take.

**CTA final:**
- Fala/narração: Fala: Chama no WhatsApp.
- CTA: Chamar no WhatsApp

**Roteiro para o cliente estudar:** Esta versão não deve aparecer no PDF porque pode divergir do roteiro aprovado.
`;

    exportPDFCliente(text, "Cliente Teste", "Reels");
    const html = mocks.previewPdfHtml.mock.calls[0][0].html;
    expect(html).toContain("T1");
    expect(html).toContain("Essa é a fala exata do primeiro take.");
    expect(html).toContain("T2");
    expect(html).toContain("Essa é a fala exata do segundo take.");
    expect(html).toContain("CTA");
    expect(html).toContain("Chama no WhatsApp.");
    expect(html).not.toContain("Esta versão não deve aparecer no PDF");
    expect(html).not.toContain(">F1<");
  });

  it("preserva duração, papel no planejamento e takes extras de roteiros longos", () => {
    const text = `
**Vídeo 1**
**Título do vídeo:** Guia completo em 90 segundos
**Abordagem utilizada:** Educacional
**Etapa do funil:** Meio
**Objetivo:** Explicar o processo
**Público:** Clientes
**Produto principal:** Serviço
**Papel no planejamento:** Aprofundamento
**Duração alvo:** 90s
**Gancho:** Você está pulando a etapa que mais muda o resultado.
**Ideia central:** Explicar cinco passos sem enrolação.
**Conexão com o planejamento:** Complementa o vídeo anterior e prepara o CTA do próximo.

**Take 1:**
- Função do take: Gancho
- Imagem: Apresentador em close
- Enquadramento: Close
- Texto na tela: O erro está aqui
- Áudio: Fala
- Fala/narração: Fala: Você está pulando a etapa que mais muda o resultado.
- Tempo: 3s

**Take 2:**
- Função do take: Passo um
- Imagem: Demonstração
- Enquadramento: Plano médio
- Texto na tela: Passo 1
- Áudio: Fala
- Fala/narração: Fala: Primeiro, faça isso.
- Tempo: 18s

**Take 3:**
- Função do take: Passo dois
- Imagem: Detalhe
- Enquadramento: Close
- Texto na tela: Passo 2
- Áudio: Narração
- Fala/narração: Narração: Depois, faça aquilo.
- Tempo: 18s

**Take 4:**
- Função do take: Prova
- Imagem: Resultado
- Enquadramento: Plano aberto
- Texto na tela: Resultado
- Áudio: Narração
- Fala/narração: Narração: Agora veja o resultado.
- Tempo: 20s

**Take 5:**
- Função do take: Fechamento do desenvolvimento
- Imagem: Apresentador
- Enquadramento: Plano médio
- Texto na tela: Último passo
- Áudio: Fala
- Fala/narração: Fala: Falta só uma coisa.
- Tempo: 20s

**CTA final:**
- Imagem: Apresentador
- Enquadramento: Close
- Texto na tela: Salve este vídeo
- Áudio: Fala
- Fala/narração: Fala: Salve para aplicar depois.
- CTA: Salvar o vídeo
`;

    const [video] = parseRoteirosFromText(text);
    expect(video.duracao_alvo).toBe("90s");
    expect(video.papel_planejamento).toBe("Aprofundamento");
    expect(video.conexao_planejamento).toContain("Complementa");
    expect(video.takes).toHaveLength(5);
    expect(video.takes[3].funcao).toBe("Prova");
    expect(video.takes[4].tempo).toBe("20s");
  });
});
