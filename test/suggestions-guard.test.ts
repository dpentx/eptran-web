import { test } from "node:test";
import assert from "node:assert/strict";
import { freshDb, schema } from "./helpers";
import {
  FLOOD_MAX_GLOBAL,
  FLOOD_MAX_PER_CHAPTER,
  contentProblem,
  floodProblem,
  listRecentFixes,
} from "../src/lib/suggestionsCore";

async function seed() {
  const db = await freshDb();
  const now = new Date("2026-12-21T12:00:00Z");
  await db.insert(schema.novels).values({
    id: "n1", slug: "eczaci-1", title: "Eczacı 1", sourceKey: "knh-1", status: "completed",
    createdAt: now, updatedAt: now,
  });
  await db.insert(schema.chapters).values(["c1", "c2"].map((id, i) => ({
    id, novelId: "n1", index: i, slug: `bolum-${i + 1}`, title: `Bölüm ${i + 1}`, content: "<p>x</p>",
    sourceFormat: "txt" as const, contentHash: id, createdAt: now, updatedAt: now,
  })));
  return { db, now };
}

function rows(n: number, chapterId: string, at: Date, status = "pending") {
  return Array.from({ length: n }, (_, i) => ({
    id: `${chapterId}-${status}-${i}-${at.getTime()}`, chapterId, selectedText: `a${i}`, suggestedText: `b${i}`,
    status: status as any, createdAt: at,
  }));
}

test("bağlantı/HTML içeren öneri reddedilir, seçilen metinde zaten varsa geçer", () => {
  assert.ok(contentProblem("kelime", "bak https://spam.example"));
  assert.ok(contentProblem("kelime", "<a href=x>tıkla</a>"));
  assert.equal(contentProblem("www.site.com adresi", "www.site.com adresinde"), null);
  assert.equal(contentProblem("dünmüş gibi", "dündü"), null);
});

test("taşkın: son 10 dakikada sitede çok öneri varsa 429 mesajı", async () => {
  const { db, now } = await seed();
  assert.equal(await floodProblem(db, schema, "c1", now), null);
  await db.insert(schema.editSuggestions).values(rows(FLOOD_MAX_GLOBAL, "c2", new Date(now.getTime() - 60_000), "rejected"));
  assert.match((await floodProblem(db, schema, "c1", now))!, /çok fazla öneri/);
  // pencere dışında kalanlar sayılmaz
  assert.equal(await floodProblem(db, schema, "c1", new Date(now.getTime() + 11 * 60_000)), null);
});

test("taşkın: bir bölümde çok bekleyen öneri varsa o bölüme yenisi alınmaz", async () => {
  const { db, now } = await seed();
  const old = new Date(now.getTime() - 24 * 3600_000);
  await db.insert(schema.editSuggestions).values(rows(FLOOD_MAX_PER_CHAPTER, "c1", old));
  assert.match((await floodProblem(db, schema, "c1", now))!, /bu bölüm/);
  assert.equal(await floodProblem(db, schema, "c2", now), null);
});

test("son düzeltmeler: yalnızca birleşenler, yeniden eskiye, kırpılmış", async () => {
  const { db, now } = await seed();
  await db.insert(schema.editSuggestions).values([
    { id: "m1", chapterId: "c1", selectedText: "dünmüş gibi", suggestedText: "dündü", status: "merged",
      createdAt: new Date(now.getTime() - 1000) },
    { id: "m2", chapterId: "c2", selectedText: "x".repeat(200), suggestedText: "y", status: "merged", createdAt: now },
    { id: "p1", chapterId: "c1", selectedText: "a", suggestedText: "b", status: "pending", createdAt: now },
  ]);
  const fixes = await listRecentFixes(db, schema, 5);
  assert.equal(fixes.length, 2);
  assert.equal(fixes[0].chapterTitle, "Bölüm 2");
  assert.ok(fixes[0].before.length <= 90 && fixes[0].before.endsWith("…"));
  assert.deepEqual([fixes[1].before, fixes[1].after, fixes[1].novelSlug], ["dünmüş gibi", "dündü", "eczaci-1"]);
});
