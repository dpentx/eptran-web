import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import type * as Schema from "../../db/schema";

/**
 * Okuyucu önerilerinin bot tarafı: bekleyenleri listele, durumunu güncelle.
 * API ince tutuldu (src/pages/api/suggestions.ts) ve test edilebilsin diye
 * mantık burada.
 */

export const SUGGESTION_STATUSES = ["pending", "pr_open", "merged", "rejected"] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

/** Bot'un ihtiyacı olan alanlar. Bölüm içeriği bilerek YOK (çok büyük). */
export interface BotSuggestion {
  id: string;
  status: SuggestionStatus;
  selectedText: string;
  contextBefore: string;
  contextAfter: string;
  suggestedText: string;
  note: string;
  prUrl: string | null;
  createdAt: string;
  chapterId: string;
  /** 0 tabanlı; library'deki dosya numarası = chapterIndex + 1 (001.txt …) */
  chapterIndex: number;
  chapterTitle: string;
  /** eptran kitap slug'ı = library cilt klasörü */
  sourceKey: string;
  novelSlug: string;
}

export async function listSuggestionsForBot(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  status: SuggestionStatus
): Promise<BotSuggestion[]> {
  const rows = await db.query.editSuggestions.findMany({
    where: eq(schema.editSuggestions.status, status),
    with: { chapter: { with: { novel: true } } },
    orderBy: (t, { asc }) => [asc(t.createdAt)],
  });
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    selectedText: r.selectedText,
    contextBefore: r.contextBefore ?? "",
    contextAfter: r.contextAfter ?? "",
    suggestedText: r.suggestedText,
    note: r.note ?? "",
    prUrl: r.prUrl ?? null,
    createdAt: r.createdAt.toISOString(),
    chapterId: r.chapterId,
    chapterIndex: r.chapter.index,
    chapterTitle: r.chapter.title,
    sourceKey: r.chapter.novel.sourceKey,
    novelSlug: r.chapter.novel.slug,
  }));
}

export const STATUS_MAX_IDS = 50;
const SUGGESTION_ID = /^[A-Za-z0-9_-]{10,40}$/;

/**
 * Gönderenin kendi önerilerinin durumu (KOReader eklentisindeki "Önerilerim").
 * Kimlik doğrulaması yok: kimlik tahmin edilemez (nanoid) ve yalnızca gönderene döner.
 * Bu yüzden önerinin metni DÖNMEZ, yalnızca durumu ve PR adresi.
 */
export async function suggestionStatuses(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  rawIds: string | null,
): Promise<{ id: string; status: SuggestionStatus; prUrl: string | null }[] | null> {
  const ids = [...new Set((rawIds ?? "").split(",").filter(Boolean))];
  if (!ids.length || ids.length > STATUS_MAX_IDS || !ids.every((id) => SUGGESTION_ID.test(id))) return null;
  return db
    .select({
      id: schema.editSuggestions.id,
      status: schema.editSuggestions.status,
      prUrl: schema.editSuggestions.prUrl,
    })
    .from(schema.editSuggestions)
    .where(inArray(schema.editSuggestions.id, ids));
}

// Geçerli durum geçişleri. merged/rejected son durumdur.
const ALLOWED: Record<SuggestionStatus, SuggestionStatus[]> = {
  pending: ["pr_open", "rejected"],
  pr_open: ["merged", "rejected"],
  merged: [],
  rejected: [],
};

const PR_URL = /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/\d+$/;

export type UpdateResult =
  | { ok: true; status: SuggestionStatus }
  | { ok: false; code: "not_found" | "invalid"; message: string };

export async function updateSuggestionStatus(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  input: { id: unknown; status: unknown; prUrl?: unknown }
): Promise<UpdateResult> {
  if (typeof input.id !== "string" || !input.id) {
    return { ok: false, code: "invalid", message: "id gerekli" };
  }
  const next = input.status as SuggestionStatus;
  if (!SUGGESTION_STATUSES.includes(next)) {
    return { ok: false, code: "invalid", message: "geçersiz status" };
  }
  let prUrl: string | null | undefined = undefined;
  if (input.prUrl !== undefined && input.prUrl !== null) {
    if (typeof input.prUrl !== "string" || !PR_URL.test(input.prUrl)) {
      return { ok: false, code: "invalid", message: "geçersiz prUrl" };
    }
    prUrl = input.prUrl;
  }

  const current = await db.query.editSuggestions.findFirst({
    where: eq(schema.editSuggestions.id, input.id),
  });
  if (!current) return { ok: false, code: "not_found", message: "öneri bulunamadı" };

  if (!ALLOWED[current.status].includes(next)) {
    return { ok: false, code: "invalid", message: `${current.status} -> ${next} geçişi yok` };
  }
  if (next === "pr_open" && !(prUrl ?? current.prUrl)) {
    return { ok: false, code: "invalid", message: "pr_open için prUrl gerekli" };
  }

  await db
    .update(schema.editSuggestions)
    .set({ status: next, ...(prUrl ? { prUrl } : {}) })
    .where(eq(schema.editSuggestions.id, current.id));
  return { ok: true, status: next };
}

/**
 * Okuyucu gönderimindeki bölümü bulur. Site `chapterId` (veritabanı kimliği) gönderir;
 * veritabanını görmeyen istemciler (KOReader eklentisi) ise kitabı ve sırasını bilir:
 * `sourceKey` (eptran kitap slug'ı, ör. "knh-11") + `chapterIndex` (0 tabanlı; library'deki
 * NNN.txt = chapterIndex + 1, epub içindekiler listesinin sırası). İkisi de yoksa ya da
 * bölüm bulunamazsa null.
 */
export async function resolveChapter(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  input: { chapterId?: unknown; sourceKey?: unknown; chapterIndex?: unknown }
) {
  if (typeof input.chapterId === "string" && input.chapterId) {
    return (await db.query.chapters.findFirst({ where: eq(schema.chapters.id, input.chapterId) })) ?? null;
  }
  const { sourceKey, chapterIndex } = input;
  if (
    typeof sourceKey !== "string" || !sourceKey || sourceKey.length > 100 ||
    typeof chapterIndex !== "number" || !Number.isInteger(chapterIndex) ||
    chapterIndex < 0 || chapterIndex > 10000
  ) {
    return null;
  }
  const novel = await db.query.novels.findFirst({ where: eq(schema.novels.sourceKey, sourceKey) });
  if (!novel) return null;
  return (
    (await db.query.chapters.findFirst({
      where: and(eq(schema.chapters.novelId, novel.id), eq(schema.chapters.index, chapterIndex)),
    })) ?? null
  );
}

// ---------------------------------------------------------------------------
// Taşkın koruması (anonim form). Bellekteki IP sınırı sunucusuz ortamda her örnekte ayrı
// sayıldığı için tek başına yetmez; bu kontroller veritabanına bakar, her örnekte aynıdır.
// Şema değişikliği gerektirmez (createdAt / status / chapterId zaten var).
// ---------------------------------------------------------------------------
export const FLOOD_WINDOW_MS = 10 * 60 * 1000;
export const FLOOD_MAX_GLOBAL = 60; // 10 dakikada bütün siteden en fazla bu kadar yeni öneri
export const FLOOD_MAX_PER_CHAPTER = 25; // bir bölümde aynı anda bekleyebilecek en fazla öneri

const LINK = /(https?:\/\/|www\.|<\s*a\b|<\s*script\b)/i;

/** Öneri metni kabul edilebilir mi? (Seçilen metinde olmayan bağlantı/HTML reddedilir.) */
export function contentProblem(selectedText: string, suggestedText: string): string | null {
  if (LINK.test(suggestedText) && !LINK.test(selectedText)) {
    return "bağlantı ya da HTML içeren öneri kabul edilmiyor";
  }
  return null;
}

/** Taşkın varsa kullanıcıya gösterilecek mesaj, yoksa null. */
export async function floodProblem(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  chapterId: string,
  now: Date = new Date(),
): Promise<string | null> {
  const since = new Date(now.getTime() - FLOOD_WINDOW_MS);
  const [recent] = await db
    .select({ n: count() })
    .from(schema.editSuggestions)
    .where(gte(schema.editSuggestions.createdAt, since));
  if ((recent?.n ?? 0) >= FLOOD_MAX_GLOBAL) {
    return "şu an çok fazla öneri geliyor, birkaç dakika sonra tekrar dene";
  }
  const [pending] = await db
    .select({ n: count() })
    .from(schema.editSuggestions)
    .where(and(eq(schema.editSuggestions.chapterId, chapterId), eq(schema.editSuggestions.status, "pending")));
  if ((pending?.n ?? 0) >= FLOOD_MAX_PER_CHAPTER) {
    return "bu bölüm için çok sayıda öneri incelemeyi bekliyor, sonra tekrar dene";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Son düzeltmeler: kütüphaneye giren (merged) okur önerileri, ana sayfada topluluk katkısı.
// ---------------------------------------------------------------------------
export interface RecentFix {
  before: string;
  after: string;
  chapterTitle: string;
  chapterSlug: string;
  novelSlug: string;
  novelTitle: string;
  createdAt: string;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

export async function listRecentFixes(
  db: LibSQLDatabase<typeof Schema>,
  schema: typeof Schema,
  limit = 5,
): Promise<RecentFix[]> {
  const rows = await db
    .select({
      before: schema.editSuggestions.selectedText,
      after: schema.editSuggestions.suggestedText,
      createdAt: schema.editSuggestions.createdAt,
      chapterTitle: schema.chapters.title,
      chapterSlug: schema.chapters.slug,
      novelSlug: schema.novels.slug,
      novelTitle: schema.novels.title,
    })
    .from(schema.editSuggestions)
    .innerJoin(schema.chapters, eq(schema.chapters.id, schema.editSuggestions.chapterId))
    .innerJoin(schema.novels, eq(schema.novels.id, schema.chapters.novelId))
    .where(eq(schema.editSuggestions.status, "merged"))
    .orderBy(desc(schema.editSuggestions.createdAt))
    .limit(Math.max(1, Math.min(limit, 20)));
  return rows.map((r) => ({
    before: clip(r.before, 90),
    after: clip(r.after, 90),
    chapterTitle: r.chapterTitle,
    chapterSlug: r.chapterSlug,
    novelSlug: r.novelSlug,
    novelTitle: r.novelTitle,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
  }));
}
