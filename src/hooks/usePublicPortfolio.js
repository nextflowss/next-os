import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { getGoogleDriveThumbnailUrl, isGoogleDrivePreviewUrl } from "@/lib/google-drive-media";

function parseList(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  return String(value || "")
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function compactMetric(value, label) {
  const number = Number(value || 0);
  if (!number) return null;
  return { valor: number.toLocaleString("pt-BR"), label };
}

function adaptWork(work, media) {
  const orderedMedia = media
    .filter((item) => item.trabalho_id === work.id && item.visivel_no_site === true)
    .sort((a, b) => Number(a.ordem_exibicao || 0) - Number(b.ordem_exibicao || 0) || Number(b.score_portfolio || 0) - Number(a.score_portfolio || 0));
  const featured = orderedMedia.find((item) => item.destaque === true) || orderedMedia[0];
  const interactions = featured
    ? Number(featured.total_interactions || 0) || Number(featured.likes || 0) + Number(featured.comments || 0) + Number(featured.saved || 0) + Number(featured.shares || 0)
    : 0;
  const metricas = [
    compactMetric(featured?.views, "Views"),
    compactMetric(featured?.reach, "Alcance"),
    compactMetric(interactions, "Interações"),
  ].filter(Boolean);
  const services = parseList(work.servicos_prestados);
  const isDriveFeatured = featured?.origem === "drive" || isGoogleDrivePreviewUrl(featured?.media_url);
  const generatedDriveCover = isDriveFeatured ? getGoogleDriveThumbnailUrl(featured?.media_url) : "";
  const featuredCover = generatedDriveCover || featured?.thumbnail_url || (!isDriveFeatured ? featured?.media_url : "") || "";

  return {
    ...work,
    id: work.id,
    cliente: work.nome_do_trabalho,
    capa: isDriveFeatured ? featuredCover || work.capa || "" : work.capa || featuredCover || "",
    cor: "from-next-pink/35 via-next-purple/20 to-black",
    tags: services.slice(0, 4),
    servicos_prestados: services,
    metricas,
    media: orderedMedia,
    instagram_permalink: featured?.permalink || "",
  };
}

export function usePublicPortfolio() {
  const query = useQuery({
    queryKey: ["portfolio-publico"],
    queryFn: async () => {
      const payload = unwrapBase44FunctionResponse(
        await base44.functions.invoke("publicPortfolio", {}),
      );
      const works = Array.isArray(payload?.works) ? payload.works : [];
      const media = Array.isArray(payload?.media) ? payload.media : [];
      return works.map((work) => adaptWork(work, media));
    },
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: 2,
  });

  return {
    works: query.data || [],
    isLoading: query.isLoading,
    error: query.error || null,
  };
}
