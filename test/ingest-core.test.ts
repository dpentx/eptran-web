/**
 * upsertNovelAndChapters mimari düzeltmeleri: durum, tekil bölüm/kitap adresi, fazla bölüm temizliği.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { asc, eq } from "drizzle-orm";
import { freshDb, schema } from "./helpers";
import { upsertNovelAndChapters } from "../src/lib/ingestCore";
import { parseTxtChapter } from "../src/lib/parseBook";

const ch = (i: number, title: string, body = `Metin ${i}.`) =>
  parseTxtChapter(`${String(i + 1).padStart(3, "0")}.txt`, `${title}\n\n${body}\n`, i);
const meta = (sourceKey: string, title = "Kitap", extra = {}) =>
  ({ sourceKey, title, author: null, description: null, ...extra });

test("yeni kitap varsayılan 'completed'; preserveExisting yolunda da durum güncellenir", async () => {
  const db = await freshDb();
  await upsertNovelAndChapters(db, schema, meta("k-1", "Kitap", { status: "ongoing" }), "txt", [ch(0, "Bölüm 1")]);
  let n = await db.query.novels.findFirst();
  assert.equal(n?.status, "ongoing");
  await upsertNovelAndChapters(db, schema, meta("k-1", "Kitap", { preserveExisting: true }), "txt", [ch(0, "Bölüm 1")]);
  n = await db.query.novels.findFirst();
  assert.equal(n?.status, "completed");
});

test("aynı başlıklı bölümler çakışmaz (eskiden unique ihlali)", async () => {
  const db = await freshDb();
  const r = await upsertNovelAndChapters(db, schema, meta("k-1"), "txt",
    [ch(0, "Ara Bölüm"), ch(1, "Bölüm 1"), ch(2, "Ara Bölüm")]);
  assert.equal(r.chaptersCreated, 3);
  const rows = await db.query.chapters.findMany({ orderBy: asc(schema.chapters.index) });
  assert.equal(new Set(rows.map((c) => c.slug)).size, 3);
  assert.equal(rows[0].slug, "ara-bolum");
  // tekrar gönderim adresleri değiştirmez
  await upsertNovelAndChapters(db, schema, meta("k-1"), "txt",
    [ch(0, "Ara Bölüm"), ch(1, "Bölüm 1"), ch(2, "Ara Bölüm", "değişti")]);
  const again = await db.query.chapters.findMany({ orderBy: asc(schema.chapters.index) });
  assert.deepEqual(again.map((c) => c.slug), rows.map((c) => c.slug));
});

test("bölüm sayısı azalınca fazlalar ve önerileri silinir", async () => {
  const db = await freshDb();
  await upsertNovelAndChapters(db, schema, meta("k-1"), "txt", [ch(0, "A"), ch(1, "B"), ch(2, "C")]);
  const third = (await db.query.chapters.findMany()).find((c) => c.index === 2)!;
  await db.insert(schema.editSuggestions).values({
    id: "s1", chapterId: third.id, selectedText: "x", suggestedText: "y", status: "pending",
    createdAt: new Date(),
  } as any);
  const r = await upsertNovelAndChapters(db, schema, meta("k-1"), "txt", [ch(0, "A"), ch(1, "B")]);
  assert.equal(r.chaptersRemoved, 1);
  assert.equal((await db.query.chapters.findMany()).length, 2);
  assert.equal((await db.query.editSuggestions.findMany()).length, 0);
});

test("aynı başlıklı iki farklı kitap ayrı adres alır", async () => {
  const db = await freshDb();
  await upsertNovelAndChapters(db, schema, meta("a-1", "Aynı"), "txt", [ch(0, "A")]);
  await upsertNovelAndChapters(db, schema, meta("b-1", "Aynı"), "txt", [ch(0, "A")]);
  const slugs = (await db.query.novels.findMany()).map((n) => n.slug).sort();
  assert.deepEqual(slugs, ["ayni", "ayni-b-1"]);
  assert.ok(await db.query.novels.findFirst({ where: eq(schema.novels.sourceKey, "b-1") }));
});
