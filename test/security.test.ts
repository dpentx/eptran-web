import { test } from "node:test";
import assert from "node:assert/strict";
import { bearerMatches } from "../src/lib/auth";
import { sanitizeHtml } from "../src/lib/parseBook";

test("bearerMatches: yalnızca tam 'Bearer <sır>' geçer; sır yoksa hiçbir şey geçmez", () => {
  assert.equal(bearerMatches("Bearer s3cr3t", "s3cr3t"), true);
  assert.equal(bearerMatches("Bearer s3cr3", "s3cr3t"), false);
  assert.equal(bearerMatches("Bearer s3cr3t-uzun", "s3cr3t"), false);
  assert.equal(bearerMatches("bearer s3cr3t", "s3cr3t"), false);
  assert.equal(bearerMatches("s3cr3t", "s3cr3t"), false);
  assert.equal(bearerMatches(null, "s3cr3t"), false);
  assert.equal(bearerMatches("Bearer ", ""), false);
  assert.equal(bearerMatches("Bearer undefined", undefined), false);
});

test("sanitizeHtml: betik, gömülü içerik ve olay öznitelikleri ayıklanır, metin kalır", () => {
  const dirty = [
    `<p onclick="x()">Bir</p>`,
    `<p onmouseover='y()'>İki</p>`,
    `<img src="a.jpg" onerror=alert(1)>`,
    `<script>alert(1)</script><SCRIPT src="//kotu.example/x.js"></SCRIPT >`,
    `<style>p{}</style>`,
    `<iframe src="https://kotu.example"></iframe><object data="x"></object><embed src="y">`,
    `<a href="javascript:alert(1)">bağ</a><a href=" JavaScript:alert(2)">bağ2</a>`,
    `<a href="https://ornek.example/sayfa">iyi bağ</a>`,
    `<base href="https://kotu.example/"><meta http-equiv="refresh" content="0;url=x">`,
    `<form action="https://kotu.example"><input name="p"></form>`,
  ].join("\n");
  const clean = sanitizeHtml(dirty);
  for (const bad of ["onclick", "onmouseover", "onerror", "<script", "<SCRIPT", "<style", "<iframe",
                     "<object", "<embed", "javascript:", "JavaScript:", "<base", "<meta", "<form"]) {
    assert.ok(!clean.includes(bad), `${bad} kalmış: ${clean}`);
  }
  for (const good of ["<p>Bir</p>", "<p>İki</p>", `<img src="a.jpg">`, "bağ</a>",
                      `<a href="https://ornek.example/sayfa">iyi bağ</a>`]) {
    assert.ok(clean.includes(good), `${good} silinmiş: ${clean}`);
  }
});
