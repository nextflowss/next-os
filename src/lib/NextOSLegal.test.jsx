/* global process */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import NextOSLegal from "../pages/NextOSLegal";
import { NEXTOS_LEGAL_SECTIONS } from "@/lib/nextos-legal-content";

afterEach(() => cleanup());

describe("documentos publicos exigidos pelo Google OAuth", () => {
  it("apresenta categorias de dados, Google APIs, renovacao, uso limitado e exclusao", () => {
    render(<MemoryRouter><NextOSLegal type="privacy" /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Política de Privacidade" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Permissões do Google solicitadas/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Como revogar a integração do Google/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Uso limitado das informações do Google/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Abrir página de contato/ })).toBeTruthy();
  });

  it("mantem a versao HTML completa e legivel sem Javascript", () => {
    for (const [type, filename] of [["privacy", "privacidade.html"], ["terms", "termos.html"]]) {
      const html = readFileSync(join(process.cwd(), "public", "next-os", filename), "utf8");
      expect(html).toContain("<!doctype html>");
      expect(html).toContain("<main>");
      expect(html).not.toContain("<script");
      expect(html).toContain("href=\"https://nextflowss.com/next-os");
      for (const [heading] of NEXTOS_LEGAL_SECTIONS[type]) {
        expect(html).toContain(heading.replaceAll("&", "&amp;"));
      }
    }
  });

  it("explicita o uso de dados do Google na politica publica", () => {
    const html = readFileSync(join(process.cwd(), "public/next-os/privacidade.html"), "utf8");
    for (const text of ["drive.file", "calendar.events", "calendar.calendarlist.readonly", "Limited Use", "revogar", "retenção", "compartilhamento", "inteligência artificial"]) {
      expect(html.toLowerCase()).toContain(text.toLowerCase());
    }
  });
});