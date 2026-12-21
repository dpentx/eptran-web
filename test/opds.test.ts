import { test } from "node:test";
import assert from "node:assert/strict";
import { allFeed, navigationFeed, seriesFeed, volumeLabel, xmlEscape } from "../src/lib/opds";

const NOW = new Date("2026-12-21T00:00:00Z");
const opts = { base: "https://site.example", repo: "o/lib", now: NOW };
const catalog = {
  repo: "dpentx/eptran-library",
  seriler: [
    {
      klasor: "kusuriya",
      seri: "kusuriya",
      ad: "Kusuriya no Hitorigoto & <Zehir>",
      ciltler: [
        { slug: "knh-11", baslik: "Vol 11", yazar: "Natsu Hyuuga", bolum_sayisi: 27, kapak: "kusuriya/knh-11/cover.jpg",
          epub: "https://github.com/dpentx/eptran-library/releases/download/knh-11/knh-11_tr.epub",
          ozet: "Maomao \"batı\" seferine çıkar." },
        { slug: "knh-2", baslik: "Vol 2", bolum_sayisi: 30, kapak: null },
        { slug: "knh-15", baslik: "Vol 15", bolum_sayisi: 24, kapak: null },
      ],
    },
    { klasor: "../kotu", ad: "Kötü", ciltler: [{ slug: "x-1" }] },
    { klasor: "bos", ad: "Boş", ciltler: [] },
  ],
};

test("kök: geçerli seriler alt katalog, kapak kapağı olan en son ciltten, Tüm ciltler girdisi", () => {
  const xml = navigationFeed(catalog, opts);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /kind=navigation/);
  assert.match(xml, /<title>Kusuriya no Hitorigoto &amp; &lt;Zehir&gt;<\/title>/);
  assert.match(xml, /3 cilt · son: Cilt 15/);
  assert.match(xml, /href="https:\/\/site.example\/opds\/seri\/kusuriya"/);
  assert.match(xml, /raw\.githubusercontent\.com\/dpentx\/eptran-library\/main\/kusuriya\/knh-11\/cover\.jpg/);
  assert.doesNotMatch(xml, /kotu/);
  assert.doesNotMatch(xml, /Boş/);
  assert.match(xml, /href="https:\/\/site.example\/opds\/tum"/);
  assert.match(xml, /<updated>2026-12-21T00:00:00.000Z<\/updated>/);
});

test("seri: ciltler doğal sırada, epub edinme bağlantısı, özet ve yazar", () => {
  const xml = seriesFeed(catalog, "kusuriya", opts)!;
  assert.match(xml, /kind=acquisition/);
  const order = [...xml.matchAll(/urn:eptran:cilt:(knh-\d+)/g)].map((m) => m[1]);
  assert.deepEqual(order, ["knh-2", "knh-11", "knh-15"]);
  assert.match(xml, /<title>Cilt 11 — Vol 11<\/title>/);
  assert.match(xml, /rel="http:\/\/opds-spec.org\/acquisition\/open-access" href="https:\/\/github.com\/dpentx\/eptran-library\/releases\/download\/knh-11\/knh-11_tr.epub" type="application\/epub\+zip"/);
  // epub alanı olmayan cilt için Release adresi üretilir
  assert.match(xml, /releases\/download\/knh-2\/knh-2_tr.epub/);
  assert.match(xml, /Maomao &quot;batı&quot; seferine çıkar\./);
  assert.match(xml, /<author><name>Natsu Hyuuga<\/name><\/author>/);
  assert.match(xml, /<dc:language>tr<\/dc:language>/);
  assert.match(xml, /rel="up" href="https:\/\/site.example\/opds"/);
});

test("seri: bilinmeyen ya da güvensiz klasör adı null", () => {
  assert.equal(seriesFeed(catalog, "yok", opts), null);
  assert.equal(seriesFeed(catalog, "../kotu", opts), null);
});

test("tüm ciltler: seri adıyla", () => {
  const xml = allFeed(catalog, opts);
  assert.match(xml, /<title>Kusuriya no Hitorigoto &amp; &lt;Zehir&gt; — Cilt 2<\/title>/);
  assert.equal([...xml.matchAll(/<entry>/g)].length, 3);
});

test("yardımcılar", () => {
  assert.equal(volumeLabel("knh-07"), "Cilt 7");
  assert.equal(volumeLabel("tek"), "tek");
  assert.equal(xmlEscape("a\u0001b'"), "ab&apos;");
});

test("siteBase: Vercel'de yönlendirilmiş alan adı, SITE_URL önceliği", async () => {
  const { siteBase } = await import("../src/lib/opds");
  const req = new Request("https://localhost/opds", { headers: { "x-forwarded-host": "site.example", "x-forwarded-proto": "https" } });
  assert.equal(siteBase(req), "https://site.example");
  assert.equal(siteBase(req, "https://sabit.example/"), "https://sabit.example");
  assert.equal(siteBase(new Request("https://a.example/x")), "https://a.example");
});
