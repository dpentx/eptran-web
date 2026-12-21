import { asc, eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema";

/**
 * Sitedeki kitapların özeti: her kitap için kaynak anahtarı (library cilt slug'ı), adres,
 * başlık, durum ve bölüm sayısı. Ana sayfada zaten görünen bilgiden fazlası yok.
 * eptran'ın haftalık sağlık kontrolü (scripts/health_check.py) bunu library ile karşılaştırır.
 */
export interface NovelSummary {
  sourceKey: string;
  slug: string;
  title: string;
  status: string;
  chapters: number;
  updatedAt: string | null;
}

export async function listNovels(db: any): Promise<NovelSummary[]> {
  const rows = await db
    .select({
      sourceKey: schema.novels.sourceKey,
      slug: schema.novels.slug,
      title: schema.novels.title,
      status: schema.novels.status,
      updatedAt: schema.novels.updatedAt,
      chapters: sql<number>`count(${schema.chapters.id})`,
    })
    .from(schema.novels)
    .leftJoin(schema.chapters, eq(schema.chapters.novelId, schema.novels.id))
    .groupBy(schema.novels.id)
    .orderBy(asc(schema.novels.sourceKey));
  return rows.map((r: any) => ({
    sourceKey: r.sourceKey,
    slug: r.slug,
    title: r.title,
    status: r.status,
    chapters: Number(r.chapters) || 0,
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : null,
  }));
}
