import { describe, expect, it } from "vitest";
import { getInstagramEmbedUrl, isInstagramPermalink } from "./instagram-media";

describe("instagram-media", () => {
  it("converte links públicos do Instagram em embed estável", () => {
    expect(getInstagramEmbedUrl("https://www.instagram.com/reel/DZWFH5SOHdT/")).toBe("https://www.instagram.com/reel/DZWFH5SOHdT/embed/");
    expect(getInstagramEmbedUrl("https://instagram.com/p/ABC_123/?igsh=test")).toBe("https://www.instagram.com/p/ABC_123/embed/");
    expect(getInstagramEmbedUrl("https://www.instagram.com/tv/ZX-987/")).toBe("https://www.instagram.com/tv/ZX-987/embed/");
  });

  it("recusa URLs que não são publicações do Instagram", () => {
    expect(getInstagramEmbedUrl("https://scontent.cdninstagram.com/video.mp4")).toBe("");
    expect(getInstagramEmbedUrl("https://www.instagram.com/nextflowss/")).toBe("");
    expect(getInstagramEmbedUrl("javascript:alert(1)")).toBe("");
    expect(isInstagramPermalink("https://www.instagram.com/reel/DZWFH5SOHdT/")).toBe(true);
  });
});
