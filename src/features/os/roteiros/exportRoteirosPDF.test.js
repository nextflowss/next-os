import { describe, expect, it, vi } from "vitest";

vi.mock("@/services/pdf/pdfDownload", () => ({ previewPdfHtml: vi.fn() }));

import { parseRoteirosFromText } from "./exportRoteirosPDF";

describe("exportRoteirosPDF", () => {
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
