import { test } from "node:test";
import assert from "node:assert/strict";
import { freshDb, schema } from "./helpers";
import { listNovels } from "../src/lib/novelsSummary";

test("kitap başına bölüm sayısı; bölümsüz kitap 0", async () => {
  const db = await freshDb();
  const now = new Date("2026-12-20T10:00:00Z");
  await db.insert(schema.novels).values([
    { id: "n1", slug: "k1", title: "K1", sourceKey: "knh-1", status: "completed", createdAt: now, updatedAt: now },
    { id: "n2", slug: "k2", title: "K2", sourceKey: "knh-11", status: "ongoing", createdAt: now, updatedAt: now },
  ]);
  await db.insert(schema.chapters).values([0, 1, 2].map((i) => ({
    id: `c${i}`, novelId: "n1", index: i, slug: `b${i}`, title: `B${i}`, content: "<p>x</p>",
    sourceFormat: "txt" as const, contentHash: `h${i}`, createdAt: now, updatedAt: now,
  })));
  const rows = await listNovels(db);
  assert.deepEqual(rows.map((r) => [r.sourceKey, r.chapters, r.status]), [
    ["knh-1", 3, "completed"],
    ["knh-11", 0, "ongoing"],
  ]);
  assert.equal(rows[0].updatedAt, "2026-12-20T10:00:00.000Z");
});
