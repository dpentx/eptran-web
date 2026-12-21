import { test } from "node:test";
import assert from "node:assert/strict";
import { groupNovels, loadCatalog, _resetCatalogCache } from "../src/lib/groups";

const nv = (key: string, cover = true, title = key) => ({
  slug: key, sourceKey: key, title, author: "Yazar", status: "ongoing",
  coverUrl: cover ? "data:image/jpeg;base64,AA" : null,
});

const catalog = {
  seriler: [
    { klasor: "kusuriya", ad: "Kusuriya", ciltler: [{ slug: "knh-1" }, { slug: "knh-11" }, { slug: "knh-2" }, { slug: "knh-15" }] },
    { klasor: "bos", ad: "Boş Seri", ciltler: [{ slug: "yok-1" }] },
  ],
};

test("aynı serinin ciltleri tek grupta, doğal sırada; kapak en son ciltten", () => {
  const items = groupNovels([nv("knh-11"), nv("knh-2"), nv("knh-1"), nv("knh-15"), nv("tek", true, "Tek Kitap")], catalog);
  assert.equal(items.length, 2);
  const s = items.find((i) => i.kind === "series")!;
  assert.ok(s.kind === "series");
  assert.deepEqual(s.group.volumes.map((v) => v.sourceKey), ["knh-1", "knh-2", "knh-11", "knh-15"]);
  assert.equal(s.group.latest.sourceKey, "knh-15");
  assert.equal(s.group.coverNovel?.sourceKey, "knh-15");
  assert.ok(items.some((i) => i.kind === "single" && i.novel.sourceKey === "tek"));
});

test("en son cildin kapağı yoksa kapağı olan bir öncekine düşer; sitede olmayan seri atlanır", () => {
  const items = groupNovels([nv("knh-1"), nv("knh-15", false)], catalog);
  assert.equal(items.length, 1);
  const s = items[0];
  assert.ok(s.kind === "series");
  assert.equal(s.group.latest.sourceKey, "knh-15");
  assert.equal(s.group.coverNovel?.sourceKey, "knh-1");
});

test("katalog yoksa düz liste", () => {
  const items = groupNovels([nv("knh-1"), nv("knh-2")], null);
  assert.ok(items.every((i) => i.kind === "single"));
});

test("loadCatalog: hata ve geçersiz biçimde null, başarıda önbellekten", async () => {
  _resetCatalogCache();
  assert.equal(await loadCatalog("o/r", (async () => { throw new Error("ağ"); }) as any), null);
  _resetCatalogCache();
  assert.equal(await loadCatalog("o/r", (async () => new Response("{}")) as any), null);
  _resetCatalogCache();
  let calls = 0;
  const ok = (async () => { calls++; return new Response(JSON.stringify(catalog)); }) as any;
  assert.equal((await loadCatalog("o/r", ok))?.seriler?.length, 2);
  await loadCatalog("o/r", ok);
  assert.equal(calls, 1);
});
