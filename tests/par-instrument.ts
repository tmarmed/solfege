// Détail par instrument sur les morceaux de groupe (à partir des analyses déjà en cache).
import fs from 'node:fs';
const f1 = (ref: any[], est: any[]) => {
  const used = new Array(est.length).fill(false); let tp = 0;
  for (const r of ref) { const i = est.findIndex((e, k) => !used[k] && e.pitch === r.pitch && Math.abs(e.start - r.debut_s) <= 0.05); if (i >= 0) { used[i] = true; tp++; } }
  const p = est.length ? tp / est.length : 0, rc = ref.length ? tp / ref.length : 0;
  return `F ${(100 * (p + rc ? 2 * p * rc / (p + rc) : 0)).toFixed(0)} (P ${(100 * p).toFixed(0)} R ${(100 * rc).toFixed(0)}) réf ${ref.length} est ${est.length}`;
};
for (const name of process.argv.slice(2)) {
  const gt = JSON.parse(fs.readFileSync(`tests/corpus/${name}.json`, 'utf8'));
  const raw = JSON.parse(fs.readFileSync(`tests/out/${name}.auto.raw.json`, 'utf8'));
  console.log(name);
  const map: Record<string, string[]> = { vocals: ['voix'], bass: ['basse'], other: ['piano', 'guitare', 'cordes', 'autre'], drums: ['batterie'] };
  for (const t of raw.tracks) {
    const ref = gt.instruments.filter((i: any) => map[t.source].includes(i.famille)).flatMap((i: any) => i.notes);
    if (t.source === 'drums') { // batterie : on compare les frappes par type
      console.log('  batterie', f1(ref, t.notes));
      continue;
    }
    console.log(`  ${t.source.padEnd(7)}`, f1(ref, t.notes), '| à l’octave près:', f1(ref.map((r: any) => ({ ...r, pitch: r.pitch % 12 })), t.notes.map((e: any) => ({ ...e, pitch: e.pitch % 12 }))));
  }
}
