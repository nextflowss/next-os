import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CycleClientFileGallery } from "./CycleClientFileGallery";

const piece = {
  id: "piece-1",
  name: "Reel 01",
  title: "Reel 01",
  type: "reels",
  status: "Aguardando cliente",
  statusKey: "aguardando_aprovacao",
  finalUrl: "https://drive.google.com/file/d/file-1/view",
};

const file = {
  id: "file-1",
  pieceId: "piece-1",
  name: "Reel 01.mov",
  mimeType: "video/quicktime",
  url: "https://drive.google.com/file/d/file-1/view",
  thumbnailUrl: "https://example.com/thumb.jpg",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CycleClientFileGallery Drive playback", () => {
  it("opens the matching video directly on Google Drive instead of mounting the Next streaming player", () => {
    const { container } = render(
      <CycleClientFileGallery files={[file]} deliverables={[piece]} portalToken="portal-token" />,
    );

    const link = screen.getByRole("link", { name: "Abrir Reel 01 no Drive" });
    expect(link.getAttribute("href")).toBe("https://drive.google.com/file/d/file-1/view");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(container.querySelector("video")).toBeNull();
  });

  it("does not expose the portal token in the Drive playback URL", () => {
    render(<CycleClientFileGallery files={[file]} deliverables={[piece]} portalToken="secret-portal-token" />);
    const href = screen.getByRole("link", { name: "Abrir Reel 01 no Drive" }).getAttribute("href");
    expect(href).not.toContain("secret-portal-token");
    expect(href).not.toContain("/functions/cycleMedia");
  });

  it("does not turn a non-Drive video URL into an external playback target", () => {
    const unsafePiece = { ...piece, finalUrl: "https://example.com/video.mp4" };
    const unsafeFile = { ...file, url: "https://example.com/video.mp4" };
    render(<CycleClientFileGallery files={[unsafeFile]} deliverables={[unsafePiece]} portalToken="portal-token" />);
    expect(screen.queryByRole("link", { name: "Abrir Reel 01 no Drive" })).toBeNull();
  });

  it("keeps one compact Arquivos button and exposes direct Drive links for entregáveis and takes brutos", () => {
    render(
      <CycleClientFileGallery
        files={[file]}
        deliverables={[piece]}
        folderUrl="https://drive.google.com/drive/folders/deliverables"
        selectedMediaFolderUrl="https://drive.google.com/drive/folders/raw-folder"
        portalToken={"t".repeat(40)}
        portalSession="session-token"
      />,
    );

    const filesButton = screen.getByRole("button", { name: /Arquivos/i });
    expect(filesButton.className).toContain("whitespace-nowrap");
    fireEvent.click(filesButton);

    expect(screen.getByRole("link", { name: /Abrir entregáveis/i }).getAttribute("href")).toBe("https://drive.google.com/drive/folders/deliverables");
    expect(screen.getByRole("link", { name: /Abrir takes brutos/i }).getAttribute("href")).toBe("https://drive.google.com/drive/folders/raw-folder");
  });
});

describe("álbum e brutos do projeto",()=>{
  it("abre o álbum vinculado e nunca a imagem avulsa de mesmo nome",()=>{
    const album={...piece,id:"album",name:"Galeria fotográfica",title:"Galeria fotográfica",type:"foto",status:"Publicado",statusKey:"publicado",quantityMode:"lote",quantityTotal:15,quantityCompleted:15,finalUrl:"https://drive.google.com/drive/folders/album-folder"};
    const rootPng={id:"png",name:"Galeria fotográfica.png",mimeType:"image/png",pieceId:"album",url:"https://drive.google.com/file/d/png/view"};
    const {container}=render(<CycleClientFileGallery deliverables={[album]} files={[rootPng]} />);
    expect(screen.getByText("15/15 fotos contratadas")).toBeTruthy();
    expect(screen.getByText("15/15 fotos")).toBeTruthy();
    expect(screen.getByRole("link",{name:"Abrir álbum Galeria fotográfica"}).getAttribute("href")).toBe(album.finalUrl);
    expect(screen.getByRole("link",{name:"Abrir álbum completo"}).getAttribute("href")).toBe(album.finalUrl);
    expect(container.querySelector('a[href*="/file/d/png"]')).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
  });
  it("não usa link legado de imagem como álbum e mostra os dois destinos dos takes",()=>{
    const album={...piece,type:"foto",quantityMode:"lote",quantityTotal:15,finalUrl:"https://drive.google.com/file/d/png/view"};
    render(<CycleClientFileGallery deliverables={[album]} rawMediaFolders={[{label:"Takes brutos · 16:9",url:"https://drive.google.com/drive/folders/horizontal"},{label:"Takes brutos · 9:16",url:"https://drive.google.com/drive/folders/vertical"}]}/>);
    expect(screen.getByText("Álbum ainda não vinculado.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:/Arquivos/i}));
    expect(screen.getByRole("link",{name:/takes brutos · 16:9/i}).getAttribute("href")).toContain("horizontal");
    expect(screen.getByRole("link",{name:/takes brutos · 9:16/i}).getAttribute("href")).toContain("vertical");
  });
});
