import { asc, eq, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import type * as Schema from "../../db/schema";

/**
 * Site araması: bölüm metinlerinde ve başlıklarında düz metin arama (/ara).
 *
 * Ayrı bir arama dizini yok; kütüphane küçük (birkaç cilt, yüz küsur bölüm) ve SQLite LIKE ile
 * tarama yeterince hızlı. İki inceliği var:
 *  - SQLite'ın LIKE'ı yalnızca ASCII harflerde büyük/küçük harf duyarsız. "şarlatan" araması
 *    "Şarlatan"ı bulsun diye sorgunun Türkçe kurallarla küçük ve baş harfi büyük biçimleri de
 *    denenir; kesme işaretinin düz (') ve tipografik (’) biçimleri eşdeğer sayılır.
 *  - Bölüm içeriği HTML. Yalnızca etiket içinde (öznitelikte) geçen eşleşmeler sonuçtan
 *    düşülür; metnin tamamı yerine eşleşmenin çevresindeki bir pencere okunur.
 */

export const MIN_QUERY = 3;
export const MAX_QUERY = 80;
export const MAX_RESULTS = 30;
const WINDOW = 700;

export function normalizeQuery(raw: string | null | undefined): string | null {
  const q = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
  return [...q].length >= MIN_QUERY ? q : null;
}

const trLower = (s: string) => s.toLocaleLowerCase("tr");
const trUpperFirst = (s: string) => (s ? s[0].toLocaleUpperCase("tr") + s.slice(1) : s);

/** LIKE/instr için denenecek yazılışlar (en fazla 8, tekrarsız). */
export function queryVariants(q: string): string[] {
  const out = new Set<string>();
  for (const base of [q, trLower(q), trUpperFirst(trLower(q))]) {
    out.add(base);
    out.add(base.replace(/'/g, "’"));
    out.add(base.replace(/’/g, "'"));
  }
  return [...out].slice(0, 8);
}

/** LIKE joker karakterlerini (%, _) ve kaçış karakterini düz metin yapar (ESCAPE '\'). */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => "\\" + c);
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " ",
};

/** HTML parçasını düz metne çevirir; pencerenin kenarında yarım kalan etiketleri de atar. */
export function stripHtml(html: string): string {
  let s = html;
  const firstGt = s.indexOf(">");
  const firstLt = s.indexOf("<");
  if (firstGt >= 0 && (firstLt < 0 || firstGt < firstLt)) s = s.slice(firstGt + 1);
  const lastLt = s.lastIndexOf("<");
  if (lastLt >= 0 && s.indexOf(">", lastLt) < 0) s = s.slice(0, lastLt);
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp);/g, (e) => ENTITIES[e] ?? e)
    .replace(/\s+/g, " ")
    .trim();
}

export interface Snippet {
  before: string;
  match: string;
  after: string;
}

/** Metinde sorgunun ilk geçtiği yer ve çevresi (Türkçe harf kurallarıyla, ' ile ’ eşdeğer). */
export function makeSnippet(text: string, q: string, radius = 90): Snippet | null {
  const norm = (s: string) => trLower(s).replace(/’/g, "'");
  let i = -1;
  let len = q.length;
  const hay = norm(text);
  if (hay.length === text.length) {
    i = hay.indexOf(norm(q));
  } else {
    // Küçük harfe çevirme uzunluğu değiştirdiyse (çok nadir) yazılışları tek tek dene.
    for (const v of queryVariants(q)) {
      i = text.indexOf(v);
      if (i >= 0) {
        len = v.length;
        break;
      }
    }
  }
  if (i < 0) return null;
  const start = Math.max(0, i - radius);
  const end = Math.min(text.length, i + len + radius);
  return {
    before: (start > 0 ? "…" : "") + text.slice(start, i),
    match: text.slice(i, i + len),
    after: text.slice(i + len, end) + (end < text.length ? "…" : ""),
  };
}

export interface SearchHit {
  novelSlug: string;
  novelTitle: string;
  chapterSlug: string;
  chapterTitle: string;
  chapterIndex: number;
  inTitle: boolean;
  snippet: Snippet | null;
}

export async function searchChapters(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  q: string,
  limit = MAX_RESULTS,
): Promise<{ hits: SearchHit[]; more: boolean }> {
  const variants = queryVariants(q);
  const c = schema.chapters;
  const n = schema.novels;
  // SQLWrapper: hem c.content hem c.title (drizzle-orm 0.45'te sütun adları tipe girdiği için
  // "typeof c.content" başlık sütununu kabul etmiyordu).
  const likeAny = (col: SQLWrapper): SQL =>
    or(...variants.map((v) => sql`${col} LIKE ${"%" + escapeLike(v) + "%"} ESCAPE '\\'`))!;
  const positions = variants.map((v) => sql`instr(${c.content}, ${v})`);
  // Tek argümanlı max() SQLite'ta toplama işlevidir; tek yazılış varsa doğrudan instr.
  const pos = positions.length === 1 ? positions[0] : sql`max(${sql.join(positions, sql`, `)})`;

  const rows = await db
    .select({
      novelSlug: n.slug,
      novelTitle: n.title,
      chapterSlug: c.slug,
      chapterTitle: c.title,
      chapterIndex: c.index,
      inTitle: sql<number>`(${likeAny(c.title)})`,
      window: sql<string>`substr(${c.content}, max(1, ${pos} - ${WINDOW / 2}), ${WINDOW})`,
    })
    .from(c)
    .innerJoin(n, eq(c.novelId, n.id))
    .where(or(likeAny(c.content), likeAny(c.title)))
    .orderBy(asc(n.title), asc(c.index))
    .limit(limit * 3 + 1);

  const hits: SearchHit[] = [];
  for (const r of rows) {
    const inTitle = Boolean(r.inTitle) && makeSnippet(r.chapterTitle, q) !== null;
    const snippet = makeSnippet(stripHtml(r.window ?? ""), q);
    if (!snippet && !inTitle) continue; // yalnızca etiket içinde geçiyor
    hits.push({
      novelSlug: r.novelSlug,
      novelTitle: r.novelTitle,
      chapterSlug: r.chapterSlug,
      chapterTitle: r.chapterTitle,
      chapterIndex: r.chapterIndex,
      inTitle,
      snippet,
    });
  }
  // Başlığında geçenler önce; sonra kitap ve bölüm sırası (sorgu sırası korunur).
  hits.sort((a, b) => Number(b.inTitle) - Number(a.inTitle));
  return { hits: hits.slice(0, limit), more: hits.length > limit || rows.length > limit * 3 };
}
