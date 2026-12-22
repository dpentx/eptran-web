import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProgressEntries } from "../src/lib/progress";

function store(entries: Record<string, string>) {
  const keys = Object.keys(entries);
  return { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => entries[k] ?? null };
}

test("ilerleme listesi: yalnızca bizim anahtarlar, en son okunan önce, bozuklar atlanır", () => {
  const list = parseProgressEntries(store({
    "novel-progress:cilt-1": JSON.stringify({ chapterSlug: "b3", chapterIndex: 2, scrollRatio: 0.5, updatedAt: 10,
                                               novelTitle: "Cilt 1", chapterTitle: "Bölüm 3" }),
    "novel-progress:cilt-2": JSON.stringify({ chapterSlug: "b1", chapterIndex: 0, scrollRatio: 0.1, updatedAt: 20 }),
    "novel-progress:bozuk": "{yarım",
    "novel-progress:eksik": JSON.stringify({ scrollRatio: 1 }),
    "baska-anahtar": JSON.stringify({ chapterSlug: "x", updatedAt: 99 }),
  }));
  assert.deepEqual(list.map((p) => p.novelSlug), ["cilt-2", "cilt-1"]);
  assert.equal(list[1].chapterTitle, "Bölüm 3");
  assert.equal(list[0].novelTitle, undefined); // eski kayıt: başlıksız
});
