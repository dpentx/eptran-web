import type { APIRoute } from "astro";
import { db, schema } from "@/lib/db";
import { suggestionStatuses } from "@/lib/suggestionsCore";

export const prerender = false;

/**
 * GET /api/suggestions/status?ids=a,b,c  ->  [{ id, status, prUrl }]
 * Bilinmeyen kimlikler yanıtta yer almaz. Ayrıntı: suggestionStatuses.
 */
export const GET: APIRoute = async ({ url }) => {
  const rows = await suggestionStatuses(db, schema, url.searchParams.get("ids"));
  return new Response(JSON.stringify(rows ?? { error: "geçersiz ids" }), {
    status: rows ? 200 : 400,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
};
