import { useEffect, useState } from "react";
import { listProgress, type ProgressEntry } from "@/lib/progress";

const MAX_ITEMS = 3;

/**
 * Ana sayfada "Okumaya devam et": bu cihazda en son okunan ciltler (localStorage, bkz.
 * lib/progress.ts). Sunucuda ve ilk çizimde boş döner; kayıtlar ancak tarayıcıda okunur,
 * böylece sunucu ile istemci çıktısı uyuşmazlığı olmaz.
 */
export default function ContinueReading() {
  const [items, setItems] = useState<ProgressEntry[]>([]);

  useEffect(() => {
    setItems(listProgress().slice(0, MAX_ITEMS));
  }, []);

  if (items.length === 0) return null;

  return (
    <section className="continue" aria-label="Okumaya devam et">
      <h2>Okumaya devam et</h2>
      <ul>
        {items.map((p) => (
          <li key={p.novelSlug}>
            <a href={`/novel/${p.novelSlug}/${p.chapterSlug}`}>
              <span className="novel">{p.novelTitle ?? p.novelSlug}</span>
              <span className="chapter">{p.chapterTitle ?? `Bölüm ${p.chapterIndex + 1}`}</span>
              <span className="pct" title="bölümde kaldığın yer">%{Math.round((p.scrollRatio ?? 0) * 100)}</span>
            </a>
          </li>
        ))}
      </ul>
      <style>{`
        .continue { margin: 0 0 2rem; }
        .continue h2 { font-family: var(--font-mono); font-size: 0.9rem; color: var(--text-dim); margin: 0 0 0.5rem; }
        .continue ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
        .continue a {
          display: grid; grid-template-columns: 1fr auto; gap: 0 1rem; padding: 0.6rem 0.8rem;
          background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
          color: inherit; text-decoration: none;
        }
        .continue a:hover { border-color: var(--accent); }
        .continue .novel { font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-dim); }
        .continue .chapter { grid-column: 1; color: var(--text); }
        .continue .pct { grid-column: 2; grid-row: 1 / span 2; align-self: center; color: var(--accent);
          font-family: var(--font-mono); font-size: 0.8rem; }
      `}</style>
    </section>
  );
}
