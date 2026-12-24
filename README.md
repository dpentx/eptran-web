<p align="center"><img src=".github/logo.svg" width="96" height="96" alt=""></p>

<h1 align="center">eptran-web</h1>

eptran çıktılarını okunabilir bir Astro sitesine dönüştürür. Veri akışı
tamamen `ononoki-dp` botu üzerinden yürür — bu site hiçbir zaman doğrudan
eptran reposuna yazmaz, sadece botla HTTP üzerinden konuşur.

Üç repo birlikte çalışır: **eptran** (çeviri pipeline'ı, Actions), **eptran-library**
(biten çevirilerin halka açık deposu) ve bu site.

```
eptran  book/<slug> PR'ı merge olunca
   │  web-ingest-on-merge.yml
   ▼
ononoki-dp bot ── POST /api/ingest ───────► bu site (Turso DB'ye yazar)
                  (bölümler gövdede)            ▲   │
                                                │   │ GET /api/suggestions?status=pending
eptran-library ◄── metni okur ── POST /api/ingest-library   │ PATCH /api/suggestions
   ▲   (bölümler library'den)                             ▼
   │  düzeltme PR'ı                         apply-suggestions.yml (eptran, 6 saatte bir)
   └─────────────────────────────────────────────┘
```

- İlk yayın: merge'de bot `/api/ingest` ile gönderir (kapak orijinal epub'tan
  çıktığı için).
- Sonraki düzeltmeler: library'de bir düzeltme PR'ı birleşince bot
  `/api/ingest-library` ile yalnızca bölümü yeniden okutur; başlık ve kapak
  değişmez.
- Her iki uç da `Authorization: Bearer $INGEST_SECRET` ister.

## Kurulum

1. `cp .env.example .env` doldur (Turso DB + `INGEST_SECRET`)
2. `npm install`
3. `npm run db:push` — şemayı Turso'ya uygular
4. `npm run dev`

## `/api/ingest` sözleşmesi

`ononoki-dp` botu, bir `book/<slug>` PR'ı eptran'da merge olunca
`multipart/form-data` ile buraya POST atar:

| alan | açıklama |
|---|---|
| `sourceKey` | `output/` altındaki klasör adı, novel eşleştirme anahtarı |
| `title`, `author`, `description` | novel metadata |
| `format` | `"epub"` veya `"txt"` |
| `file` | format `epub` ise tek `.epub` |
| `files[]` | format `txt` ise `001_..txt`, `002_..txt` ... sıralı dosyalar |

Header: `Authorization: Bearer $INGEST_SECRET`

Epub varsa her zaman epub tercih edilir (OPF spine sırasına göre otomatik
bölünür); yalnızca epub yoksa `txt` fallback'i kullanılır. (Bot şu an `txt`
gönderiyor; bölüm sırası library'deki `NNN.txt` sırasıyla birebir aynıdır.)

Testler: `npm test` (yerel libSQL dosyası + sahte library, ağ gerekmez). `CI` iş akışı
(`.github/workflows/ci.yml`) her PR'da ve main'e girişte testleri ve `npm run build`'i çalıştırır.
Bot uçlarındaki sır denetimi tek yerde, sabit sürede yapılır (`src/lib/auth.ts`).

## `/api/ingest-library` sözleşmesi

Metin [eptran-library](https://github.com/dpentx/eptran-library) reposuna
taşındığı için bot dosyaları gövdeye koymak yerine sadece **hangi cildin**
okunacağını söyler, site metni library'den kendisi çeker (public repo, token
gerekmez):

```json
POST /api/ingest-library
{ "series": "kusuriya", "slug": "knh-11", "sourceKey": "knh-11", "ref": "main" }
```

| alan | açıklama |
|---|---|
| `series`, `slug` | library'deki `<seri>/<cilt>` yolu (zorunlu) |
| `sourceKey` | novel eşleştirme anahtarı; verilmezse `slug` |
| `ref` | dal / etiket / commit (varsayılan `main`) |

Header: `Authorization: Bearer $INGEST_SECRET` (`/api/ingest` ile aynı).

- `<seri>/index.json`'dan başlık, yazar ve `bolum_sayisi` okunur; bölümler
  `001.txt … NNN.txt` olarak çekilir. Library ana dalındaki **yayın biçimi**
  (ilk satır başlık) `parseTxtChapter` ile olduğu gibi okunur; biçim tanımı
  library README'sindedir.
- Aynı yazma mantığı `/api/ingest` ile ortaktır (`src/lib/ingestCore.ts`): içerik
  hash'i değişmeyen bölüme dokunulmaz, bot'un push'u ile library'den çekme aynı
  metin için aynı hash'i üretir.
- Novel zaten varsa başlık, yazar ve kapak **değiştirilmez**; yalnızca
  bölümler eklenir/güncellenir. Library'de bir düzeltme birleşince aynı çağrı
  yeniden ingest işi görür.
- Ortam: `LIBRARY_REPO` (opsiyonel, varsayılan `dpentx/eptran-library`).

## OPDS kataloğu (e-okuyucular)

KOReader, Moon+ Reader, Thorium gibi okuyuculara **`<site>/opds`** adresi OPDS kataloğu
olarak eklenebilir (KOReader: dosya yöneticisi → Ara menüsü → OPDS kataloğu → +).

| adres | içerik |
|---|---|
| `/opds` | gezinme: her seri bir alt katalog (kapak en son ciltten) + "Tüm ciltler" |
| `/opds/seri/<klasor>` | serinin ciltleri, doğal sırada (knh-2, knh-11'den önce) |
| `/opds/tum` | bütün ciltler |

Veri eptran-library'nin `catalog.json`'undan gelir (ana sayfadaki akordiyonla aynı kaynak,
5 dk önbellek); veritabanına dokunulmaz. Cildin kısa özeti (`ozet.json`) varsa kitap
bilgisinde görünür. Epub bağlantısı doğrudan GitHub Release'e gider (Vercel fonksiyon
yanıtı ~4.5 MB ile sınırlı, ciltler daha büyük). Mantık `src/lib/opds.ts`'dedir (testli).
İstenirse `SITE_URL` ortam değişkeni bağlantılardaki kök adresi sabitler.

## `GET /api/novels`

Herkese açık, salt okunur özet: `{ novels: [{ sourceKey, slug, title, status, chapters,
updatedAt }] }`. eptran'ın haftalık sağlık kontrolü (`scripts/health_check.py`) site ile
library'yi bununla karşılaştırır.

## Okuma ilerlemesi

Sunucuda **tutulmaz**. Her cihaz kendi `localStorage`'ında
(`src/lib/progress.ts`) novel bazlı son bölüm + scroll oranını saklar.
Bölüm listesinde "kaldığın yer" rozeti ve ana sayfadaki "Okumaya devam et" listesi
(en son okunan 3 cilt, bölümde kalınan yüzdeyle; `src/components/ContinueReading.tsx`)
buradan gelir.

## Arama

`/ara?q=...` (ve her sayfanın üstündeki kutu): bölüm metinlerinde ve başlıklarında düz metin
arar, eşleşmenin çevresini gösterir. Ayrı bir dizin yok, SQLite `LIKE` ile tarar
(`src/lib/search.ts`, testli). LIKE yalnızca ASCII'de büyük/küçük harf duyarsız olduğu için
sorgunun Türkçe küçük ve baş harfi büyük biçimleri de denenir; `'` ile `’` eşdeğer sayılır;
yalnızca HTML öznitelikleri içinde geçen eşleşmeler düşülür. En az 3, en fazla 80 karakter.

## Görülme sayacı

Bölüme girişte `/api/chapters/[id]/view` çağrılır, DB'de basit bir sayaç
artırılır (kullanıcı bazlı tekilleştirme yok).

## Typo / bağlam düzeltme önerileri

Okuyucu metni seçip öneri gönderdiğinde `edit_suggestions` tablosuna
`status: "pending"` olarak düşer. `ononoki-dp` botu periyodik olarak bunları
çeker, **eptran-library**'de ilgili `<seri>/<kitap>/NNN.txt` dosyasını bulup
düzeltme PR'ı açar ve durumu günceller (eptran'daki `apply_suggestions.py`):

| uç | açıklama |
|---|---|
| `GET /api/suggestions?status=pending` | Bot için **ince** liste (bölüm içeriği yok): `id, status, selectedText, contextBefore, contextAfter, suggestedText, note, prUrl, createdAt, chapterId, chapterIndex, chapterTitle, sourceKey, novelSlug`. Eskiden yeniye sıralı. `NNN = chapterIndex + 1`. |
| `GET /api/suggestions/status?ids=a,b` | Kimlik doğrulaması yok; gönderenin elindeki kimliklerin (en çok 50) `id, status, prUrl` bilgisi. Öneri metni dönmez. KOReader eklentisindeki "Önerilerim" kullanır. |
| `PATCH /api/suggestions` | `{ id, status, prUrl? }`. Geçişler: `pending → pr_open \| rejected`, `pr_open → merged \| rejected`. `pr_open` için github.com PR adresi gerekli; `merged`/`rejected` son durumdur. |

Her ikisi de `Authorization: Bearer $INGEST_SECRET` ister. Mantık
`src/lib/suggestionsCore.ts`'dedir (testli).

PR birleşince bot `POST /api/ingest-library` ile bölümü yeniden okutur, düzeltme
sitede görünür. Bot metni otomatik uygulayamadığı öneriyi (metin bulunamadı ya
da birden fazla yerde geçiyor) `rejected` yapar.

**Kötüye kullanıma karşı** (anonim form, şema değişikliği gerektirmez):

- görünmez tuzak alan (`website`) doluysa kayıt açılmaz;
- IP başına 10 dakikada 10 gönderim (sunucusuz örnek başına, en iyi çaba);
- veritabanına bakan, her örnekte aynı olan sınırlar: son 10 dakikada bütün siteden en
  fazla 60 yeni öneri, bir bölümde aynı anda en fazla 25 bekleyen öneri (aşılırsa 429);
- seçilen metinde olmayan bağlantı ya da HTML içeren öneri reddedilir (400);
- aynı bölüm + aynı metin + aynı öneri zaten bekliyorsa ikinci kayıt açılmaz.

Mantık `src/lib/suggestionsCore.ts`'de (`contentProblem`, `floodProblem`; testli).

**Son düzeltmeler:** ana sayfa, kütüphaneye giren (`merged`) son 5 okur önerisini
gösterir (`listRecentFixes`). Topluluk katkısı görünür olsun diye.

**EPUB indir:** kitap sayfası, cilt library'de yayımlıysa Release'teki epub'a bağlantı ve
(sitede açıklama yoksa) `ozet.json`'daki kısa özeti gösterir.

Şu an gönderimler anonim (`submitterId: null`). Google/GitHub login
eklendiğinde bu alan doldurulacak ve PR'lar ononoki-dp adına ama
kullanıcı referansıyla açılabilecek.
