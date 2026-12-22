export interface ChapterProgress {
  chapterSlug: string;
  chapterIndex: number;
  scrollRatio: number; // 0..1, sayfa içindeki konum
  updatedAt: number;
  // Ana sayfadaki "Okumaya devam et" listesi için (eski kayıtlarda yok).
  novelTitle?: string;
  chapterTitle?: string;
}

export interface ProgressEntry extends ChapterProgress {
  novelSlug: string;
}

const KEY_PREFIX = "novel-progress:";

/** novelSlug bazlı - her novel için ayrı, sadece bu cihazda saklanır. */
export function getProgress(novelSlug: string): ChapterProgress | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY_PREFIX + novelSlug);
    return raw ? (JSON.parse(raw) as ChapterProgress) : null;
  } catch {
    return null;
  }
}

export function setProgress(novelSlug: string, progress: ChapterProgress) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY_PREFIX + novelSlug, JSON.stringify(progress));
  } catch {
    // localStorage dolu/kapalı olabilir, sessizce yut
  }
}

/** Bu cihazda kaydedilmiş bütün ilerlemeler, en son okunan önce. Bozuk kayıtlar atlanır. */
export function parseProgressEntries(store: { length: number; key(i: number): string | null; getItem(k: string): string | null }): ProgressEntry[] {
  const out: ProgressEntry[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key || !key.startsWith(KEY_PREFIX)) continue;
    try {
      const p = JSON.parse(store.getItem(key) ?? "null");
      if (!p || typeof p.chapterSlug !== "string" || typeof p.updatedAt !== "number") continue;
      out.push({ ...p, novelSlug: key.slice(KEY_PREFIX.length) });
    } catch {
      // bozuk kayıt: yok say
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function listProgress(): ProgressEntry[] {
  if (typeof window === "undefined") return [];
  try {
    return parseProgressEntries(localStorage);
  } catch {
    return [];
  }
}

/** Bölüm sayfasında scroll takibi için basit debounce yardımcı. */
export function debounce<T extends (...args: any[]) => void>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout>;
  return ((...args: any[]) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  }) as T;
}
