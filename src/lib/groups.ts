/**
 * Ana sayfa için ciltleri serilere gruplar (akordiyon listeleme).
 *
 * Seri bilgisi veritabanında yok; eptran-library'nin kökündeki catalog.json'dan gelir
 * (her seri ve ciltlerinin slug'ları; cilt slug'ı = novels.sourceKey). Katalogda olmayan
 * kitaplar tek başına kart olarak kalır. Katalog alınamazsa hiçbir şey gruplanmaz, sayfa
 * eskisi gibi düz liste gösterir.
 */

export interface NovelLike {
  slug: string;
  sourceKey: string;
  title: string;
  author: string | null;
  status: string;
  coverUrl: string | null;
}

export interface CatalogVolume {
  slug?: string;
  baslik?: string | null;
  yazar?: string | null;
  bolum_sayisi?: number;
  epub?: string | null;
  /** library köküne göre kapak yolu */
  kapak?: string | null;
  /** cildin kısa özeti (ozet.json) */
  ozet?: string | null;
}

export interface Catalog {
  repo?: string;
  seriler?: { klasor?: string; seri?: string; ad?: string; ciltler?: CatalogVolume[] }[];
}

export interface SeriesGroup<N extends NovelLike> {
  key: string;
  name: string;
  /** doğal sırayla (knh-2, knh-11'den önce) */
  volumes: N[];
  /** en son çıkan (sıradaki en büyük) ve kapağı olan cilt; kapak yoksa null */
  coverNovel: N | null;
  latest: N;
}

export type HomeItem<N extends NovelLike> =
  | { kind: "series"; group: SeriesGroup<N> }
  | { kind: "single"; novel: N };

export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, "tr", { numeric: true, sensitivity: "base" });
}

export function groupNovels<N extends NovelLike>(novels: N[], catalog: Catalog | null): HomeItem<N>[] {
  const bySource = new Map(novels.map((n) => [n.sourceKey, n]));
  const used = new Set<string>();
  const groups: SeriesGroup<N>[] = [];

  for (const s of catalog?.seriler ?? []) {
    const vols: N[] = [];
    for (const c of s.ciltler ?? []) {
      const n = c.slug ? bySource.get(c.slug) : undefined;
      if (n && !used.has(n.sourceKey)) {
        vols.push(n);
        used.add(n.sourceKey);
      }
    }
    if (vols.length === 0) continue;
    vols.sort((a, b) => naturalCompare(a.sourceKey, b.sourceKey));
    const latest = vols[vols.length - 1];
    const coverNovel = [...vols].reverse().find((v) => v.coverUrl) ?? null;
    groups.push({
      key: s.klasor || s.seri || latest.sourceKey,
      name: s.ad || s.seri || s.klasor || latest.title,
      volumes: vols,
      coverNovel,
      latest,
    });
  }

  const items: HomeItem<N>[] = groups.map((group) => ({ kind: "series", group }));
  for (const n of novels) {
    if (!used.has(n.sourceKey)) items.push({ kind: "single", novel: n });
  }
  // Seriler ve tek kitaplar adına göre; ad aynıysa doğal sıra.
  const label = (i: HomeItem<N>) => (i.kind === "series" ? i.group.name : i.novel.title);
  return items.sort((a, b) => naturalCompare(label(a), label(b)));
}

// ---------------------------------------------------------------------------
// catalog.json, kısa süreli bellek önbelleğiyle (sunucusuz örnek başına).
// ---------------------------------------------------------------------------

const CATALOG_TTL_MS = 5 * 60 * 1000;
let cached: { at: number; data: Catalog | null } | null = null;

export async function loadCatalog(repo: string, fetchImpl: typeof fetch = fetch): Promise<Catalog | null> {
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) return cached.data;
  let data: Catalog | null = null;
  try {
    const res = await fetchImpl(`https://raw.githubusercontent.com/${repo}/main/catalog.json`, {
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const json = await res.json();
      if (json && typeof json === "object" && Array.isArray(json.seriler)) data = json;
    }
  } catch {
    data = null; // ağ hatası: düz listeye düş
  }
  // Hata durumunu da kısa süre (30 sn) önbelleğe al ki her istek 3 sn beklemesin.
  cached = { at: data ? Date.now() : Date.now() - CATALOG_TTL_MS + 30_000, data };
  return data;
}

export function _resetCatalogCache() {
  cached = null;
}
