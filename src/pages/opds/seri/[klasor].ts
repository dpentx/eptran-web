import type { APIRoute } from "astro";
import { DEFAULT_LIBRARY_REPO } from "@/lib/library";
import { loadCatalog } from "@/lib/groups";
import { opdsResponse, seriesFeed, siteBase } from "@/lib/opds";

export const prerender = false;

export const GET: APIRoute = async ({ params, request }) => {
  const repo = import.meta.env.LIBRARY_REPO || DEFAULT_LIBRARY_REPO;
  const catalog = await loadCatalog(repo);
  if (!catalog) return new Response("katalog alınamadı, biraz sonra tekrar dene", { status: 503 });
  const base = siteBase(request, import.meta.env.SITE_URL);
  const xml = seriesFeed(catalog, params.klasor ?? "", { base, repo });
  if (!xml) return new Response("seri bulunamadı", { status: 404 });
  return opdsResponse(xml, "acquisition");
};
