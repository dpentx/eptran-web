import { nanoid } from "nanoid";
import { eq, and, gte, inArray } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import crypto from "node:crypto";
import type * as Schema from "../../db/schema";
import type { ParsedChapter } from "./parseBook";

/**
 * /api/ingest (bot push) ve /api/ingest-library (library'den çekme) AYNI
 * novel + bölüm yazma mantığını kullanır; böylece iki yoldan gelen aynı metin
 * aynı hash'i üretir ve birbirini bozmaz.
 */

export interface NovelInput {
  sourceKey: string;
  title: string;
  author: string | null;
  description: string | null;
  /** data: URI; verilmezse mevcut kapak korunur. */
  coverDataUri?: string | null;
  /**
   * true ise novel zaten varsa başlık/yazar/açıklama DEĞİŞTİRİLMEZ (sadece
   * updatedAt). library'den gelen metadata zayıf olabilir (ör. başlık yerine slug),
   * mevcut güzel başlığı ezmemesi için.
   */
  preserveExisting?: boolean;
  /**
   * Kitabın yayın durumu. Verilmezse "completed": bugün iki ingest yolu da yalnızca kitap PR'ı
   * merge edildikten (onaylanıp library'ye girdikten) sonra çağrılıyor. Eskiden hiç
   * ayarlanmıyordu; bitmiş ciltler sitede sonsuza dek "devam ediyor" görünüyordu.
   */
  status?: "ongoing" | "completed";
}

export interface IngestResult {
  novelId: string;
  chaptersCreated: number;
  chaptersUpdated: number;
  chaptersRemoved: number;
}

export async function upsertNovelAndChapters(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  novel: NovelInput,
  format: "epub" | "txt",
  parsedChapters: ParsedChapter[]
): Promise<IngestResult> {
  const existing = await db.query.novels.findFirst({
    where: eq(schema.novels.sourceKey, novel.sourceKey),
  });

  const now = new Date();
  let novelId = existing?.id;

  const status = novel.status ?? "completed";

  if (!existing) {
    novelId = nanoid();
    await db.insert(schema.novels).values({
      id: novelId,
      slug: await uniqueNovelSlug(db, schema, slugify(novel.title) || slugify(novel.sourceKey), novel.sourceKey),
      title: novel.title,
      author: novel.author,
      description: novel.description,
      coverUrl: novel.coverDataUri ?? null,
      sourceKey: novel.sourceKey,
      status,
      createdAt: now,
      updatedAt: now,
    });
  } else if (novel.preserveExisting) {
    await db
      .update(schema.novels)
      .set({ status, updatedAt: now })
      .where(eq(schema.novels.id, existing.id));
  } else {
    await db
      .update(schema.novels)
      .set({
        title: novel.title,
        author: novel.author,
        description: novel.description,
        // kapak sadece yeni bir tane geldiyse güncellenir; gelmediyse eskisi kalır
        ...(novel.coverDataUri ? { coverUrl: novel.coverDataUri } : {}),
        status,
        updatedAt: now,
      })
      .where(eq(schema.novels.id, existing.id));
  }

  let created = 0;
  let updated = 0;

  // Bölüm adresleri (slug) bir kitap içinde tekil olmalı (chapters_novel_slug_idx). Başlıktan
  // türetildikleri için aynı başlıklı iki bölüm (ör. iki "Ara Bölüm") eskiden ingest'i unique
  // ihlaliyle düşürüyordu. Çakışan slug'a sıra numarası eklenir; mevcut bölümlerin adresi korunur.
  const existingRows = await db.query.chapters.findMany({
    where: eq(schema.chapters.novelId, novelId!),
    columns: { index: true, slug: true },
  });
  const slugByIndex = new Map(existingRows.map((r) => [r.index, r.slug]));

  for (const ch of parsedChapters) {
    const contentHash = crypto.createHash("sha256").update(ch.content).digest("hex");
    const base = slugify(ch.title) || `bolum-${ch.index + 1}`;
    const takenByOther = (slug: string) =>
      [...slugByIndex.entries()].some(([i, sl]) => sl === slug && i !== ch.index);
    const chapterSlug = takenByOther(base) ? `${base}-${ch.index + 1}` : base;

    const existingChapter = await db.query.chapters.findFirst({
      where: and(eq(schema.chapters.novelId, novelId!), eq(schema.chapters.index, ch.index)),
    });

    if (!existingChapter) {
      slugByIndex.set(ch.index, chapterSlug);
      await db.insert(schema.chapters).values({
        id: nanoid(),
        novelId: novelId!,
        index: ch.index,
        slug: chapterSlug,
        title: ch.title,
        content: ch.content,
        sourceFormat: format,
        contentHash,
        viewCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      created++;
    } else if (existingChapter.contentHash !== contentHash) {
      // eptran aynı bölümü tekrar çevirip düzeltmiş olabilir (ör. devam eden
      // çeviri veya kabul edilen bir öneri sonrası) - içeriği güncelle,
      // view_count'u koru.
      await db
        .update(schema.chapters)
        .set({ title: ch.title, content: ch.content, contentHash, updatedAt: now })
        .where(eq(schema.chapters.id, existingChapter.id));
      updated++;
    }
  }

  // Kitap yeniden gönderildiğinde bölüm sayısı azaldıysa (yeniden çeviri, birleştirilen bölüm)
  // artık var olmayan bölümler silinir; eskiden sitede eski içerikle asılı kalıyorlardı.
  // SQLite'ta yabancı anahtar zinciri varsayılan kapalı olduğundan öneriler elle silinir.
  let removed = 0;
  if (parsedChapters.length > 0) {
    const stale = await db.query.chapters.findMany({
      where: and(eq(schema.chapters.novelId, novelId!), gte(schema.chapters.index, parsedChapters.length)),
      columns: { id: true },
    });
    const ids = stale.map((r) => r.id);
    if (ids.length) {
      await db.delete(schema.editSuggestions).where(inArray(schema.editSuggestions.chapterId, ids));
      await db.delete(schema.chapters).where(inArray(schema.chapters.id, ids));
      removed = ids.length;
    }
  }

  return { novelId: novelId!, chaptersCreated: created, chaptersUpdated: updated, chaptersRemoved: removed };
}

/** Kitap adresi tekil olmalı (novels_slug_idx); aynı başlıklı iki cilt ingest'i düşürmesin. */
async function uniqueNovelSlug(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  base: string,
  sourceKey: string
): Promise<string> {
  const taken = await db.query.novels.findFirst({ where: eq(schema.novels.slug, base) });
  if (!taken) return base;
  return `${base}-${slugify(sourceKey)}`.slice(0, 100);
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}
