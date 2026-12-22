import { test } from "node:test";
import assert from "node:assert/strict";
import { freshDb, schema } from "./helpers";
import {
  escapeLike, makeSnippet, normalizeQuery, queryVariants, searchChapters, stripHtml,
} from "../src/lib/search";

async function seed() {
  const db = await freshDb();
  const now = new Date("2026-12-22T10:00:00Z");
  await db.insert(schema.novels).values([
    { id: "n1", slug: "cilt-1", title: "Cilt 1", sourceKey: "knh-1", status: "completed", createdAt: now, updatedAt: now },
  ]);
  const ch = (i: number, title: string, content: string) => ({
    id: `c${i}`, novelId: "n1", index: i, slug: `b${i}`, title, content,
    sourceFormat: "txt" as const, contentHash: `h${i}`, createdAt: now, updatedAt: now,
  });
  await db.insert(schema.chapters).values([
    ch(0, "Bölüm 1: Maomao", `<p>${"Uzun bir giriş. ".repeat(80)}Şarlatan doktor yine çay içiyordu.</p>`),
    ch(1, "Bölüm 2: Şarlatan", "<p>Başlıkta geçiyor, metinde başka şey.</p>"),
    ch(2, "Bölüm 3: Jinshi", "<p>Jinshi’nin gülümsemesi tehlikeliydi. Yüzde 50 indirim yoktu.</p>"),
    ch(3, "Bölüm 4: Etiket", `<p class="şarlatanlık">Yalnızca öznitelikte.</p>`),
  ]);
  return db;
}

test("sorgu: en az 3 karakter, boşluklar sadeleşir; LIKE jokerleri kaçışlanır", () => {
  assert.equal(normalizeQuery("  ab "), null);
  assert.equal(normalizeQuery("  çay   içiyordu "), "çay içiyordu");
  assert.equal(escapeLike("50%_x\\"), "50\\%\\_x\\\\");
  const v = queryVariants("jinshi'nin");
  for (const x of ["jinshi'nin", "jinshi’nin", "Jinshi'nin", "Jinshi’nin"]) assert.ok(v.includes(x), x);
  assert.ok(queryVariants("ılık").includes("Ilık"));
  assert.ok(queryVariants("işte").includes("İşte"));
});

test("pencere ve özet: yarım etiketler atılır, Türkçe büyük/küçük harf eşleşir", () => {
  assert.equal(stripHtml(`ss="x">Merhaba <b>dünya</b> &amp; sen</p><p cla`), "Merhaba dünya & sen");
  const s = makeSnippet("Uzun bir metin. Şarlatan doktor geldi.", "şarlatan", 5);
  assert.deepEqual(s, { before: "…tin. ", match: "Şarlatan", after: " dokt…" });
  assert.equal(makeSnippet("hiçbir şey", "yok"), null);
});

test("arama: Türkçe harf, kesme işareti, başlık önce, öznitelik eşleşmesi düşer", async () => {
  const db = await seed();
  const r = await searchChapters(db, schema, "şarlatan");
  assert.deepEqual(r.hits.map((h) => h.chapterSlug), ["b1", "b0"]);
  assert.equal(r.hits[0].inTitle, true);
  assert.equal(r.hits[1].snippet?.match, "Şarlatan");
  assert.ok(r.hits[1].snippet!.after.startsWith(" doktor"));

  const j = await searchChapters(db, schema, "jinshi'nin gülümsemesi");
  assert.deepEqual(j.hits.map((h) => h.chapterSlug), ["b2"]);
  assert.equal(j.hits[0].snippet?.match, "Jinshi’nin gülümsemesi");

  const pct = await searchChapters(db, schema, "50%");
  assert.deepEqual(pct.hits.map((h) => h.chapterSlug), []); // "%" joker değil, düz metin
  const yuzde = await searchChapters(db, schema, "Yüzde 50");
  assert.deepEqual(yuzde.hits.map((h) => h.chapterSlug), ["b2"]);
});
