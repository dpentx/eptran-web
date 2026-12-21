/**
 * OPDS 1.2 kataloğu (KOReader, Moon+ Reader, Thorium, Librera... "OPDS kataloğu ekle").
 *
 *   /opds                 gezinme beslemesi: her seri bir girdi + "Tüm ciltler"
 *   /opds/seri/<klasor>   edinme beslemesi: serinin ciltleri
 *   /opds/tum             edinme beslemesi: bütün ciltler
 *
 * Veri eptran-library'nin catalog.json'undan gelir (ana sayfadaki akordiyonla aynı kaynak);
 * veritabanına dokunulmaz. Epub bağlantıları doğrudan GitHub Release'e gider: Vercel
 * fonksiyon yanıtı ~4.5 MB ile sınırlı, ciltler bundan büyük, bu yüzden vekil (proxy) yok.
 * Kapaklar raw.githubusercontent.com'dan.
 */

import type { Catalog, CatalogVolume } from "./groups";

type CatalogSeries = NonNullable<Catalog["seriler"]>[number];
export type OpdsCatalog = Catalog;

export interface FeedOptions {
  /** sitenin kökü, sonda / olmadan (örn. https://eptran-web-virid.vercel.app) */
  base: string;
  /** catalog.json'daki repo yoksa kullanılacak library reposu */
  repo: string;
  /** beslemenin "updated" zamanı (test edilebilsin diye dışarıdan) */
  now?: Date;
}

export const NAV_TYPE = "application/atom+xml;profile=opds-catalog;kind=navigation";
export const ACQ_TYPE = "application/atom+xml;profile=opds-catalog;kind=acquisition";
export const SAFE_FOLDER = /^[a-z0-9][a-z0-9._-]{0,99}$/;

const SLUG_NUM = /(\d+)$/;

export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    // XML 1.0'da geçersiz kontrol karakterleri
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, "tr", { numeric: true, sensitivity: "base" });
}

export function volumeLabel(slug: string): string {
  const m = slug.match(SLUG_NUM);
  return m ? `Cilt ${Number(m[1])}` : slug;
}

function rawUrl(repo: string, path: string): string {
  return `https://raw.githubusercontent.com/${repo}/main/${path.split("/").map(encodeURIComponent).join("/")}`;
}

function epubUrl(repo: string, v: CatalogVolume): string | null {
  if (v.epub && /^https:\/\//.test(v.epub)) return v.epub;
  if (!v.slug) return null;
  return `https://github.com/${repo}/releases/download/${encodeURIComponent(v.slug)}/${encodeURIComponent(v.slug)}_tr.epub`;
}

function link(rel: string, href: string, type: string, title?: string): string {
  return `<link rel="${xmlEscape(rel)}" href="${xmlEscape(href)}" type="${xmlEscape(type)}"${
    title ? ` title="${xmlEscape(title)}"` : ""
  }/>`;
}

function feed(o: { id: string; title: string; selfHref: string; selfType: string; base: string;
                   updated: string; entries: string[]; up?: string }): string {
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">`,
    `<id>${xmlEscape(o.id)}</id>`,
    `<title>${xmlEscape(o.title)}</title>`,
    `<updated>${o.updated}</updated>`,
    `<author><name>eptran</name><uri>${xmlEscape(o.base)}</uri></author>`,
    link("self", o.selfHref, o.selfType),
    link("start", `${o.base}/opds`, NAV_TYPE, "eptran kütüphanesi"),
    o.up ? link("up", o.up, NAV_TYPE) : "",
    ...o.entries,
    `</feed>`,
    "",
  ].filter(Boolean).join("\n");
}

function sortedVolumes(s: CatalogSeries): CatalogVolume[] {
  return [...(s.ciltler ?? [])].filter((v) => v.slug).sort((a, b) => naturalCompare(a.slug!, b.slug!));
}

/** URL'de kullanılabilir klasör adı olan ve en az bir cildi bulunan seriler. */
function validSeries(cat: OpdsCatalog): CatalogSeries[] {
  return (cat.seriler ?? []).filter((s) => s.klasor && SAFE_FOLDER.test(s.klasor) && sortedVolumes(s).length > 0);
}

function seriesName(s: CatalogSeries): string {
  return s.ad || s.seri || s.klasor || "Seri";
}

/** Kök: her seri bir alt katalog. */
export function navigationFeed(cat: OpdsCatalog, opts: FeedOptions): string {
  const repo = cat.repo || opts.repo;
  const updated = (opts.now ?? new Date()).toISOString();
  const entries: string[] = [];
  for (const s of validSeries(cat)) {
    const vols = sortedVolumes(s);
    const latest = vols[vols.length - 1];
    const cover = [...vols].reverse().find((v) => v.kapak)?.kapak;
    entries.push([
      `<entry>`,
      `<title>${xmlEscape(seriesName(s))}</title>`,
      `<id>urn:eptran:seri:${xmlEscape(s.klasor!)}</id>`,
      `<updated>${updated}</updated>`,
      `<content type="text">${xmlEscape(`${vols.length} cilt · son: ${volumeLabel(latest.slug!)}`)}</content>`,
      link("subsection", `${opts.base}/opds/seri/${encodeURIComponent(s.klasor!)}`, ACQ_TYPE),
      cover ? link("http://opds-spec.org/image/thumbnail", rawUrl(repo, cover), "image/jpeg") : "",
      `</entry>`,
    ].filter(Boolean).join("\n"));
  }
  const total = validSeries(cat).reduce((n, s) => n + sortedVolumes(s).length, 0);
  if (total > 0) {
    entries.push([
      `<entry>`,
      `<title>Tüm ciltler</title>`,
      `<id>urn:eptran:tum</id>`,
      `<updated>${updated}</updated>`,
      `<content type="text">${total} cilt</content>`,
      link("subsection", `${opts.base}/opds/tum`, ACQ_TYPE),
      `</entry>`,
    ].join("\n"));
  }
  return feed({ id: "urn:eptran:kok", title: "eptran kütüphanesi", selfHref: `${opts.base}/opds`,
                selfType: NAV_TYPE, base: opts.base, updated, entries });
}

function volumeEntry(v: CatalogVolume, s: CatalogSeries, repo: string, updated: string, withSeries: boolean): string {
  const label = volumeLabel(v.slug!);
  const title = withSeries ? `${seriesName(s)} — ${label}` : `${label}${v.baslik ? ` — ${v.baslik}` : ""}`;
  const parts = [`${v.bolum_sayisi ?? "?"} bölüm`, "Türkçe çeviri (eptran)"];
  const summary = v.ozet ? `${v.ozet}\n\n${parts.join(" · ")}` : parts.join(" · ");
  const epub = epubUrl(repo, v);
  return [
    `<entry>`,
    `<title>${xmlEscape(title)}</title>`,
    `<id>urn:eptran:cilt:${xmlEscape(v.slug!)}</id>`,
    `<updated>${updated}</updated>`,
    v.yazar ? `<author><name>${xmlEscape(v.yazar)}</name></author>` : "",
    `<dc:language>tr</dc:language>`,
    `<dc:identifier>urn:eptran:${xmlEscape(v.slug!)}</dc:identifier>`,
    `<category term="${xmlEscape(s.klasor || "")}" label="${xmlEscape(seriesName(s))}"/>`,
    `<summary type="text">${xmlEscape(summary)}</summary>`,
    v.kapak ? link("http://opds-spec.org/image", rawUrl(repo, v.kapak), "image/jpeg") : "",
    v.kapak ? link("http://opds-spec.org/image/thumbnail", rawUrl(repo, v.kapak), "image/jpeg") : "",
    epub ? link("http://opds-spec.org/acquisition/open-access", epub, "application/epub+zip", "EPUB") : "",
    `</entry>`,
  ].filter(Boolean).join("\n");
}

/** Bir serinin ciltleri. Seri yoksa null. */
export function seriesFeed(cat: OpdsCatalog, folder: string, opts: FeedOptions): string | null {
  if (!SAFE_FOLDER.test(folder)) return null;
  const s = validSeries(cat).find((x) => x.klasor === folder);
  if (!s) return null;
  const repo = cat.repo || opts.repo;
  const updated = (opts.now ?? new Date()).toISOString();
  const entries = sortedVolumes(s).map((v) => volumeEntry(v, s, repo, updated, false));
  return feed({ id: `urn:eptran:seri:${folder}`, title: seriesName(s),
                selfHref: `${opts.base}/opds/seri/${encodeURIComponent(folder)}`, selfType: ACQ_TYPE,
                base: opts.base, updated, entries, up: `${opts.base}/opds` });
}

/** Bütün ciltler (seri adıyla). */
export function allFeed(cat: OpdsCatalog, opts: FeedOptions): string {
  const repo = cat.repo || opts.repo;
  const updated = (opts.now ?? new Date()).toISOString();
  const entries: string[] = [];
  for (const s of validSeries(cat)) {
    for (const v of sortedVolumes(s)) entries.push(volumeEntry(v, s, repo, updated, true));
  }
  return feed({ id: "urn:eptran:tum", title: "Tüm ciltler", selfHref: `${opts.base}/opds/tum`,
                selfType: ACQ_TYPE, base: opts.base, updated, entries, up: `${opts.base}/opds` });
}

export function opdsResponse(xml: string, kind: "navigation" | "acquisition"): Response {
  return new Response(xml, {
    headers: {
      "Content-Type": `application/atom+xml;profile=opds-catalog;kind=${kind};charset=utf-8`,
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}

/** İsteğin kökü. Vercel'de Astro'nun `url`'i localhost gösterir; gerçek alan adı
 *  x-forwarded-host / host başlığındadır. SITE_URL verilirse o kazanır. */
export function siteBase(request: Request, override?: string): string {
  if (override && /^https?:\/\//.test(override)) return override.replace(/\/+$/, "");
  const h = request.headers;
  const host = (h.get("x-forwarded-host") || h.get("host") || "").split(",")[0].trim();
  const proto = (h.get("x-forwarded-proto") || "").split(",")[0].trim() || "https";
  if (host && /^[a-z0-9.:-]+$/i.test(host)) return `${proto === "http" ? "http" : "https"}://${host}`;
  const u = new URL(request.url);
  return `${u.protocol}//${u.host}`;
}
