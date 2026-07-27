import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { toast } from "sonner";

let running = false;

export async function downloadPdfHtml({ html, title = "documento" }) {
  if (running) return false;
  running = true;

  const modal = document.createElement("div");
  modal.className = "fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4";
  modal.innerHTML = '<div class="rounded-2xl border border-border bg-card px-5 py-4 text-sm font-semibold text-foreground shadow-xl">Preparando PDF…</div>';
  document.body.appendChild(modal);

  let source;
  let link;
  let objectUrl;
  try {
    source = document.createElement("div");
    source.style.cssText = "position:fixed;left:-100000px;top:0;width:794px;background:#fff;color:#111;";
    source.innerHTML = html;
    document.body.appendChild(source);

    const canvas = await html2canvas(source, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#fff",
      logging: false,
    });
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const width = pdf.internal.pageSize.getWidth();
    const height = pdf.internal.pageSize.getHeight();
    const imageHeight = canvas.height * width / canvas.width;
    for (let offset = 0; offset < imageHeight; offset += height) {
      if (offset) pdf.addPage();
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, -offset, width, imageHeight);
    }

    objectUrl = URL.createObjectURL(pdf.output("blob"));
    link = document.createElement("a");
    link.href = objectUrl;
    link.download = `${title}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    link = undefined;

    const urlToRevoke = objectUrl;
    setTimeout(() => URL.revokeObjectURL(urlToRevoke), 0);
    objectUrl = undefined;
    toast.success("PDF baixado com sucesso.");
    return true;
  } catch {
    toast.error("Não foi possível gerar o PDF.");
    return false;
  } finally {
    link?.remove();
    source?.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    modal.remove();
    running = false;
  }
}
