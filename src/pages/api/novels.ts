import type { APIRoute } from "astro";
import { db } from "@/lib/db";
import { listNovels } from "@/lib/novelsSummary";

export const prerender = false;

/**
 * GET /api/novels -> { novels: [{ sourceKey, slug, title, status, chapters, updatedAt }] }
 *
 * Herkese açık, salt okunur (ana sayfadaki bilginin makine okunur hali). eptran'ın haftalık
 * sağlık kontrolü site ile library'yi bununla karşılaştırır.
 */
export const GET: APIRoute = async () => {
  const novels = await listNovels(db);
  return new Response(JSON.stringify({ novels }), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
};
