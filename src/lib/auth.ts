import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Bot uçları (/api/ingest, /api/ingest-library, /api/purge, /api/suggestions GET/PATCH) için
 * "Authorization: Bearer <INGEST_SECRET>" denetimi. Eskiden her uç `auth !== \`Bearer ${secret}\``
 * ile kendi karşılaştırmasını yapıyordu; düz string karşılaştırması ilk farklı karakterde durur,
 * bu da yanıt süresinden sırrın sızmasına (zamanlama saldırısı) kapı aralar. İki tarafın SHA-256
 * özetleri sabit sürede karşılaştırılır (uzunluk farkı da sızmaz). Sır tanımlı değilse hiçbir
 * istek geçmez.
 */
export function bearerMatches(header: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || !header) return false;
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

export function botAuthorized(request: Request): boolean {
  return bearerMatches(request.headers.get("authorization"), import.meta.env.INGEST_SECRET);
}
