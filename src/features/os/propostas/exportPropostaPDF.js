// @ts-nocheck
/**
 * Exportador de Proposta Comercial IA - Next Agência.
 * Gera PDF personalizado com logo, paleta da marca e cabeçalho claro/profissional.
 */

const NEXT_LOGO_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAACMCAYAAABCtSQoAAAR2UlEQVR4nO3deZxU1ZUH8N+5r9auhU0bWgISASGBSYyoidGA0ag4iIyOXYkbagwQ95gYTBxj0x81GTM66iSuE3Abt27UuCtKxAUxBDCyCprIKlt3Vy+1vXrv3jN/VFcDStEFtlY1fb7/8e7rV7f4vFN3O+8+QAghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCFEN0KlroAQhTBAAAOYZwFrCDiUgXkARjEQM+2FQohywmBi1Fmdn1dnMWrUl1GncuUpdQWE2Fl7QDIhpl9Hjee40KCRoND3QFYVmJKAboZylqD1o/cIMTf3N3UWUM0EMiWu/pdOAliUjTrUWYSY/hgIcOSJiwE9tY3bhm/m9VajScAHDyIUQKWJcu/woWsYTz6UdlsepkxsAwPEYAKgAJLutRBfpnyXmcOPj+XIY8uXhm7iS7wnmJGq6jOBOJj68U+848yCiuvZDs9q5fDsmRx89IhPX6+nd6+F+FJ0BG+07pym8F3u5d4Ti249j7aGcV3wUo6H73Y58vhcDtdXf4yaQO66MkkrxBdqR8v74riVod9lh6n++zSO/Qr1MTf6zzTrQ7cxhx/5kMP117D//iGvo0aGiUJ8EdrHrGBwYGPotr9/Qw3qknHred5jzHsVN7ATnrWEQ69U7vxZQogukm8dOfz4JZM9x8ikkxDdxc7j0wf8U98sZV2EEHupo/vcZ9Hg0z1jkqWujxBiL9Sh2gKAV/2/Gt+fotJ93keyTiZK4k5sIwB4yvy1aiu3ygTTPpIAFiW1Sm+Re/BzkP88URKVeIMBIGnSbV153Sr0mt6V1yt3EsCiJOoBDQAp2Ju68rrD0d8FgHEY1yMSOCSARUmtwOb5XXpBxQEASCDRI8bVPeJXSnR/oa8M4hGTL8AB3zocnmAQzWtWY/2LL2Dja3N2CdRNlPADwGIsdkpTUyF6kHNxYqizc/p/9xiOLVvFF7Wm+YJtcT5/axP/uDnJ529t4glz/sJfmzKNKw6sdABgFA2ctfPf1jCrauZONwfornpEN0OUrzW4w/9dXLe8AW3Dd1ceGjiQJ7z0KioGVCHb2gqycrHIxoCUgicUgvJ6kdqw0ax+4Wk1dPbSJbMXP3oUgTQDlH8umJkpBqh6wIBov1l3ljGwKKnhuCJrgRoKlp87GZEhX0W2tRXK6wUpBVIKyuMBKQU3mYQdj8PXuzcd/stfYcA1lx70MCgAAJO2bw9PSDTeOXH75uNBhHoiDSKuZrZqmPeLe3+/+BKi+yIQb0Xr0YXK+44aDZ3Ngqzd36qkFJRlwbgOsg0NSAY48A8cZQHAzSNn4d/v33DWwU1q7qTmbW+dmmo675Lly8P1RLqWyOwP3WuZxBJljSxPeyd4z6M9IoIihUyvoFo55mDC4oVoPGYEzr5mYfaM34ew4IeHHL3gjMHHrPxqvw3j7cYH/E3ZWbVEa8FMpexe53cNIdTu03PQ0gKLspZtjudaX+4krojA2kD1jqhjvzHeBwCvXvVNJ94/mOi1LYvxt/zd/PrEF82vf/r+oAnPtfymd9Isn5BseOS0tu3fm0EzqFTda0KtIdQaRo2qK2Inzk+TFliU3GD0u2Y9Gm/eXZndHAcpq/MABmCMRsAbDI/YGh0OYHvtcUOcS8zbDfB6hiaDfuV1WR3+3Drzrec/5vXfOCC08NwRZ799fJ+z3m+6dMFJoSvvHdbsPHUXUQLIzV6vBHKB/QXiyOyJQHoNtZ23el825pMWWJTMuPYGpDcqWgqdY8ebQZYqYotJIgYbr8+H1dGWke2HtDerN4EULG2YCUhHvcoO+61BK+Jc/Yu3de0pc/Gza1cfPXZ+4sEmV68cbzfeMCkdH1JLZOoBw8xUzWyBu3ZHj3zX+S13yTkZtj/g8JMzEXzqSAIxgTQBnNuYb8+fKwEsSqayvYXxWp6Cs9DZ5jjY1SDqPH6IyLDXg0/6o1/+WKjNXQfKbfwBAEozyDDsoIfSvQNWuNWlcfcsN7+c8Iq57sIlg854oum6A9a2rTg12fDoeGf72Bkzdu1ed1Ug58e8Y9O//dG3U7WY6b44+RNrwwIOPzaXw38+0+AOPyGmcxWvLti1lgAWJZPPh07q5MZC52SaGmGcbG5Fd08IAIONV6FhQDCYP2z7VAuIQNh1ckoZhtIM7SGkevst9ig1au4mM+X81/QNp79TMeXWDWeNXpyet/SyS94+iZsmn7Z9VaSeSNd0ce7E1+mg/11qNtBPMjO9AxNXWj/PPvD993lZPYd7LePQs1cA9SFCvWbsflwuASxK7gNse7dQmR2PwzhOcS0wA+yx0Do42nFft/UNZqCAgi0nA5bOxXY64lWZqN+q/LiNT7t+gb7+1Lk8/epV3znxhZYHw8nIqpPdxp/WEpmuaoV5DHuHqwFH7nzstuwr6rDkb+hf07cOe9m8eYcTblvGkedOI5DZ3SSXBLAoa9n2AIYqYibaGDI+D0L9q/z5Q8le3lbk5qE6Dbp899rxK0r3Dlj+tKHvPLjKXHX6HH3DuUuqJryYuPvfGrb8EUT8eXa57Nhw/qNnRifJHr27c17Ry9Qp6VvouPR/HrxEv/cMh2dPjyGmP71ZvQSwKLk95UPb8Th0sS2wYdIWMLDZe2j+mONTDRouOu+D73QdzgUzW7nutRP0Wocs2IzLT3vJnXzv5kvHO/HTCe1j4n0wA/MUAKx0Vk5fpT/Z4zXe0R+qManrqc59/WaOPntJfskpXy4BLEruepzqViK6ZndlbevWknGcouKPwWS0hp1sHcmAHwBU2t6U1Q4IULwP70uyNIOYkY54VbbCotN/vwpn/vGfZwNAHWGvki9yb12811uLN1yumHPes/q9H23ieFE/LD/M3El12Zf/m6NvH7FzEEsAi5I7FFfaALYVKndaW0DK6jz6GARjkPCavvMALwAMXt22nrRJK1L4PO87U5qhvRYhbePo+rWHgzmQmxgrriudC7h6RZjmcPTls9/Dgpm/tuv3qhs+3a7zz3demg7smMWWABZlYRtajy1UlmlsKjIbCyDNSIWtwDwcpQAgPTDYypbKdsWsExlD7AUqNyTCr1w9J/dKmCL+jlFnEWrNDMSYo89cu0IveeiHmbv2OolqHTfQ/zivTuTo8mEAUIMaJQEsyp7dHO94jLAzZAyyvYNq5ZjDCAD+ctJXTLpC2YqpC943SkxKoaLNbRr4Ukv7hgGFfxryLyonxDQHnj94RuTxOc86f7lpdPJaz4dm6z7F3pt6deAp576T2v8pASzKnx1vAhUzC92RDx22Jh55sh8AXqge4jo+1UL82bXgvcVgA/Ij4KiFo1fGsowaVSjdMbfkM4MIMc3hP5+ZtD5Z9HP7gRMmpe/4XJ2BLdxCD2XfGAEAtah1JYBFSeXTKYegX8HdJLPx9ha4iHxobVwEvcFQ//XOSAB48LghDhEagGLSMQtjsLGgLIczjk2Z+wqfB2LUeGKIaWBokCP1dy3l5fXfS9/U77bsy12yfrzexDs2P5AAFmWh157yoVuaQaq4fGgi0h6vDyujrSPaD2l/xmyEskDF/ALsBoO1Bx74KEAO21dWJC6en2t9d30EMDdRVacItS5H649ARL3zJ+eli7+ZvI7eM+u6LNbiSPXLZ2bJ00iipDryoeHdXugcu6kJ7LpFrQWDwez1YHOl1Sd/KJhw10MFAd67Rji37MQmQEHLNdm2pE5cFU5Nm8lgRaBPBW+dBcQMAYYjT/9su97028vth4NPuH/t8m2r1nLDt6l97C0BLEoqnw/ditSGQufYTU3QxawF54rZeC00VgUC+cNpn2rzaQJx8WNgBhsCsZ9Clq1TC7KO+nE0O/WD3KTUjkcMcxlZMyxCzOWKugGs+L439d8mnpe+16znxi98zzkJYFEW1mDL3wqV2c3t+dCqqBYY7LXQOqR3R5e15QB/plcDA5qpmIQQA9Y+8lnMQEon/qsi2eu6AGLZ/Izyjo9iBdQTodblyJ8nuIjf99vsswfV2E9/aZtFyhhYlD07HofJZgHqfCaajCHjtRAdUNXRAqcivpb2Hu8eA4vBzGAdpJDlsrPB1ZnxoeSU6QB0bsybf7wP7ctDZBibPRx98paPzUfPn5i6uerLDF5AWmBRJn6BE0O34tXdvic4/0SSx+PpdBBLhsm1GEMa6Gv5Y66ftmt2gT00WO0TVeQhn5XhxNMBNlMpNa2BUeMBqjUhltueFjUKGJVbHgo9PhrKzHoyO+/IMzN/KMkWzdICi7JwC6Y4lYh+sLuyxPp1ZNzi86FZa6TSiUMZCABAKJHdaOssU27HOt71fDCD3QAFLGKkUzpxWbBtyhlITGtsz6By8+vH7Wu7nFvbfXJaK5rfvTjzp5IFLyAtsCgThFi2EtGC+dDZ5mb4+/SFcd3O+sEEzUh5dd/56OcFGjP9P0xtsCxKK1IVBhods12AIYD9FPbYJrnI4cxFkeSlS3Mzyit4R5eZKZfHHNMcrevLXHf3UrMqdlb6LrPSfFLSlyNIAIuysQ2tYwuV2U1NiA4dnhsD76klplw6ZTLs8T+HIQpoxKaB/sTA7Y7j2WnhJzdR5VUEpdKm7faGRK9rB+OidK7LHNMdb3TIPYTQ3mWuOx7Gnnmn8+qQy+yHyuKtJtKFFt2Cnd9etvNRMFgbcLQiMGnohQcCwKaBbtYo3mrlbneTm6iqsFx2tzqcnViRmHLVIKywc+u7te6O4M09hHAfXlMcefLGLbRlzumZ28smeAFpgUU3YcfzDR58A6z3vI8daQ3k88EaiWPvUbLx97dWIbk2Z+yumqVPUvyQsFZ4N7b4MyzQDZKDRB8p3PGCf8q5ePXhy5l7zodnabV45KgEsysYI9IusRmPb7spCgwbxpNffgvL6Cq4Fs+vCGw7DtW0svrEWq+67Z5eTjrIO4St9J2GsNRIV8EOBkIaNd/U/UO8uxGPOu90uHrpdhcX+qwanVtTi+VSh8nH3zuRhZ5+D9JYtUF5v/nUqYM4lRPr79EXjsvcx/6or0LB4UY+4t3vElxTdA2ORdwAd//5Wbv367spDAwfyCY88gQPHHIFsczPYGIAIHr8f5PFizcMPYv7PLutR93SP+rKi/FUiMm8b2o4rVB6srOTDrr4GB582CZ6KEFhrtH70IZb94XasffaZHnc/97gvLPYPFVVVHD1kKDINDWhe/YHcx0IIIYQQoqfJ50MP30M+tPissk4TEz1PFMF4qevQnUgAi7KwY39oq2A+tBCizB2MAw8rdR2EEEKInmcE+kVKXYfuRMbAoqz8CEfrzs8SQpQlxiLvAESXl7oe3YW0wKKsEI5wNFhmooUQQgghhBBC7Nd25EMP+EWp69JdyCSWKDu94Jd86CJJAIuykc+HtmBtKXVdhBD7qD9Co0pdByGEEKLnGQN4S10HIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEII0aP8P4I6weAyOIvFAAAAAElFTkSuQmCC";
const NEXT_CNPJ = "51.057.096/0001-65";

function escapeHTML(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function normalizeProposalMarkdown(content = "") {
  let text = String(content || "").replace(/\r\n/g, "\n").trim();

  // Remove conversas antes da proposta final. Ex.: "Perfeito! Vou gerar agora..."
  const start = text.search(/^\s*#{0,3}\s*Proposta\s+Comercial\b/im);
  if (start > 0) text = text.slice(start).trim();

  // Remove mensagens pós-geração que não pertencem à proposta.
  const stopSignals = [
    /^\s*Proposta\s+gerada\s+com\s+sucesso!?/im,
    /^\s*Deseja\s+que\s+eu\s+ajuste/im,
    /^\s*Se\s+quiser,?\s+eu\s+posso/im,
    /^\s*Se\s+precisar,?\s+eu\s+posso/im,
    /^\s*Pronto[!.]?\s+.*$/im,
  ];
  for (const signal of stopSignals) {
    const match = text.search(signal);
    if (match > 0) text = text.slice(0, match).trim();
  }

  // Converte links markdown para texto legível no PDF impresso.
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1");

  return text.trim();
}

function markdownToHTML(md = "") {
  let html = escapeHTML(normalizeProposalMarkdown(md));

  html = html
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/^---$/gm, "<hr>");

  html = html.replace(/\|(.+)\|\n\|[-| :]+\|\n((?:\|.+\|\n?)*)/g, (_match, header, rows) => {
    const ths = header.split("|").filter(Boolean).map((h) => `<th>${h.trim()}</th>`).join("");
    const trs = rows.trim().split("\n").filter(Boolean).map((row) => {
      const tds = row.split("|").filter(Boolean).map((d) => `<td>${d.trim()}</td>`).join("");
      return `<tr>${tds}</tr>`;
    }).join("");
    return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
  });

  const lines = html.split("\n");
  let out = "";
  let inList = false;
  for (const line of lines) {
    const bullet = line.match(/^[-*✅🚀📅💳📱📧🌟💡⏱️]\s*(.+)$/);
    const numbered = line.match(/^\d+\.\s+(.+)$/);
    if (bullet || numbered) {
      if (!inList) { out += "<ul>"; inList = true; }
      out += `<li>${bullet ? bullet[1] : numbered[1]}</li>`;
      continue;
    }
    if (inList) { out += "</ul>"; inList = false; }
    if (/^<h[123]>|^<hr>|^<table/.test(line.trim())) {
      out += line;
    } else if (line.trim()) {
      out += `<p>${line}</p>`;
    }
  }
  if (inList) out += "</ul>";
  return out;
}

function extractTitle(content = "") {
  const clean = normalizeProposalMarkdown(content);
  const h1 = clean.match(/^#\s+(.+)$/m);
  if (h1?.[1]) return h1[1].trim();
  const h2 = clean.match(/^##\s+(.+)$/m);
  if (h2?.[1]) return h2[1].trim();
  const plain = clean.match(/^\s*Proposta\s+Comercial\s*[—-]\s*(.+)$/im);
  if (plain?.[1]) return `Proposta Comercial — ${plain[1].trim()}`;
  return "Proposta Comercial Next";
}

export function isProposalContent(content = "") {
  const clean = normalizeProposalMarkdown(content);
  const text = String(clean || "").toLowerCase();
  const hasHeader = /^\s*#{0,3}\s*proposta\s+comercial\b/im.test(clean);
  if (!hasHeader) return false;

  const sectionSignals = [
    "apresentação",
    "diagnóstico",
    "contexto do cliente",
    "objetivo da proposta",
    "solução recomendada",
    "escopo",
    "metodologia",
    "cronograma",
    "investimento",
    "condições comerciais",
    "forma de pagamento",
    "validade da proposta",
    "próximos passos",
    "encerramento",
    "serviços inclusos",
    "plano recomendado",
  ];
  const matched = sectionSignals.filter((s) => text.includes(s));
  return matched.length >= 3;
}

const CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #141217; background: #ffffff; font-size: 13px; }
  .page { width: 100%; }
  .brand-strip { height: 7px; background: linear-gradient(90deg, #FF00C8 0%, #7A2CFF 48%, #00E5E5 100%); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cover {
    min-height: 170px;
    padding: 26px 46px 24px;
    background: linear-gradient(135deg, #FFFFFF 0%, #FBF7FF 48%, #FFF3FB 100%);
    color: #141217;
    border-bottom: 1px solid #EBE7F1;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .topbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; }
  .brand { display: flex; align-items: center; gap: 13px; }
  .logo-wrap {
    width: 96px; min-height: 46px; padding: 9px 12px;
    border-radius: 16px;
    background: transparent;
    box-shadow: none; border: 1px solid #E9E3F0;
    display: flex; align-items: center; justify-content: center;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .logo { max-width: 86px; max-height: 38px; object-fit: contain; }
  .tag { font-size: 10px; letter-spacing: 2.2px; text-transform: uppercase; color: #6E6877; font-weight: 800; }
  .company { margin-top: 5px; font-size: 10.5px; color: #3B3742; font-weight: 700; }
  .date-card {
    min-width: 128px; padding: 10px 12px;
    border: 1px solid #E6E0EE;
    border-radius: 14px;
    background: rgba(255,255,255,.78);
    text-align: right; font-size: 10.5px; color: #6E6877;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .date-card strong { color: #141217; font-size: 11px; }
  .cover h1 { margin-top: 24px; max-width: 720px; font-size: 29px; line-height: 1.08; font-weight: 900; letter-spacing: -.8px; color: #141217; }
  .cover p { margin-top: 10px; max-width: 720px; color: #4F4A56; font-size: 13px; line-height: 1.55; }
  .pill-row { display:flex; flex-wrap:wrap; gap: 8px; margin-top: 15px; }
  .pill { border: 1px solid #E6E0EE; background:#fff; border-radius:999px; padding:6px 10px; font-size:10.5px; font-weight:800; color:#3B3742; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .content { padding: 26px 46px 40px; }
  .content > h1:first-child { display: none; }
  h1 { font-size: 22px; line-height: 1.2; font-weight: 900; margin: 20px 0 12px; color: #141217; }
  h2 { font-size: 16.5px; line-height: 1.25; font-weight: 900; margin: 22px 0 10px; padding: 10px 12px; border-left: 4px solid #FF00C8; background: #FBF7FF; border-radius: 0 12px 12px 0; color: #141217; break-after: avoid; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  h3 { font-size: 14px; line-height: 1.3; font-weight: 850; margin: 15px 0 6px; color: #24202a; }
  p { font-size: 12.6px; line-height: 1.62; color: #383441; margin: 6px 0; }
  strong { color: #141217; font-weight: 850; }
  em { color: #4E4858; }
  ul { padding-left: 18px; margin: 8px 0 12px; }
  li { font-size: 12.6px; line-height: 1.62; color: #383441; margin: 3px 0; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; margin: 14px 0 18px; font-size: 11.5px; page-break-inside: avoid; border: 1px solid #E7E2EE; border-radius: 14px; overflow: hidden; }
  thead { background: #F2E8FF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  th { background: #F2E8FF; color: #241B2F; padding: 9px 10px; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .45px; border-bottom: 1px solid #E1D7EA; }
  td { padding: 8px 10px; border-bottom: 1px solid #EFEAF5; color: #383441; vertical-align: top; }
  tr:last-child td { border-bottom: none; }
  tr:nth-child(even) td { background: #FCFAFF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  hr { border: none; border-top: 1px solid #E7E2EE; margin: 18px 0; }
  .signature { margin-top: 30px; padding: 18px 20px; border: 1px solid #E7E2EE; border-radius: 18px; background: linear-gradient(135deg, #FAF7FF 0%, #FFFFFF 100%); page-break-inside: avoid; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .signature strong { color: #FF00C8; }
  .signature .small { font-size: 10.5px; color: #6E6877; margin-top: 3px; }
  .footer { margin-top: 28px; padding-top: 13px; border-top: 2px solid #141217; display: flex; justify-content: space-between; gap: 24px; font-size: 10px; color: #6E6877; }
  .footer b { color: #141217; }
  @media print {
    @page { margin: 0.45in; }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

export function exportPropostaPDF(content, titulo = "Proposta Comercial Next") {
  const cleanContent = normalizeProposalMarkdown(content);
  if (!isProposalContent(cleanContent)) {
    alert("Essa mensagem ainda não parece uma proposta comercial final. Peça para a IA gerar a proposta final antes de exportar.");
    return;
  }

  const extractedTitle = extractTitle(cleanContent);
  const finalTitle = extractedTitle || titulo || "Proposta Comercial Next";
  const today = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
  const htmlContent = markdownToHTML(cleanContent);
  const win = window.open("", "_blank");
  if (!win) { alert("Permita pop-ups para gerar o PDF da proposta."); return; }

  win.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHTML(finalTitle)}</title>
  <style>${CSS}</style>
</head>
<body>
  <div class="page">
    <div class="brand-strip"></div>
    <section class="cover">
      <div class="topbar">
        <div class="brand">
          <div class="logo-wrap"><img class="logo" src="${NEXT_LOGO_URL}" alt="Next Agência" /></div>
          <div>
            <div class="tag">Marketing · Sistemas · IA · Design · Impressos</div>
            <div class="company">Next Agência · CNPJ ${NEXT_CNPJ}</div>
          </div>
        </div>
        <div class="date-card">Gerado em<br><strong>${today}</strong></div>
      </div>
      <h1>${escapeHTML(finalTitle)}</h1>
      <p>Documento comercial personalizado para apresentar diagnóstico, solução recomendada, escopo, investimento e próximos passos com clareza profissional.</p>
      <div class="pill-row">
        <span class="pill">Proposta personalizada</span>
        <span class="pill">Escopo estratégico</span>
        <span class="pill">PDF Next OS</span>
      </div>
    </section>
    <main class="content">
      ${htmlContent}
      <div class="signature">
        <p><strong>NEXT.</strong> Agência de Marketing, Desenvolvimento, IA, Design e Impressos.</p>
        <p class="small">CNPJ ${NEXT_CNPJ} · Proposta gerada com apoio do Assistente de Propostas IA da Next OS.</p>
      </div>
      <div class="footer">
        <div><b>NEXT.</b> Proposta Comercial</div>
        <div>CNPJ ${NEXT_CNPJ} · ${today}</div>
      </div>
    </main>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 450); };</script>
</body>
</html>`);
  win.document.close();
}
