import type { APIRoute } from "astro";
import { DEFAULT_LIBRARY_REPO } from "@/lib/library";
import { loadCatalog } from "@/lib/groups";
import { navigationFeed, opdsResponse, siteBase } from "@/lib/opds";

export const prerender = false;

/** OPDS kökü (bkz. src/lib/opds.ts). Okuyucuya eklenecek adres: <site>/opds */
export const GET: APIRoute = async ({ request }) => {
  const repo = import.meta.env.LIBRARY_REPO || DEFAULT_LIBRARY_REPO;
  const catalog = await loadCatalog(repo);
  if (!catalog) return new Response("katalog alınamadı, biraz sonra tekrar dene", { status: 503 });
  const base = siteBase(request, import.meta.env.SITE_URL);
  return opdsResponse(navigationFeed(catalog, { base, repo }), "navigation");
};
