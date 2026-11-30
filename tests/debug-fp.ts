import fs from 'node:fs';
const name = process.argv[2], mode = process.argv[3] ?? 'solo';
const gt = JSON.parse(fs.readFileSync(`tests/corpus/${name}.json`, 'utf8'));
const raw = JSON.parse(fs.readFileSync(`tests/out/${name}.${mode}.raw.json`, 'utf8'));
const ref = gt.instruments.filter((i: any) => !i.percussion).flatMap((i: any) => i.notes);
const est = raw.tracks.filter((t: any) => t.source !== 'drums').flatMap((t: any) => t.notes);
const used = new Set<number>();
const kinds: Record<string, number> = {};
const amps: number[] = [], durs: number[] = [], tpAmps: number[] = [], tpDurs: number[] = [];
const offs: number[] = [];
for (const e of est) {
  let hit = -1;
  ref.forEach((r: any, i: number) => { if (!used.has(i) && r.pitch === e.pitch && Math.abs(r.debut_s - e.start) <= 0.05 && hit < 0) hit = i; });
  if (hit >= 0) { used.add(hit); tpAmps.push(e.amplitude); tpDurs.push(e.end - e.start); offs.push(e.start - ref[hit].debut_s); continue; }
  amps.push(e.amplitude); durs.push(e.end - e.start);
  // classer le faux positif
  const same = ref.filter((r: any) => r.pitch === e.pitch && r.debut_s < e.start + 0.05 && r.fin_s > e.start - 0.05);
  const sounding = ref.filter((r: any) => r.debut_s < e.start + 0.06 && r.fin_s > e.start);
  let kind = 'autre';
  if (same.length) kind = same.some((r: any) => Math.abs(r.debut_s - e.start) < 0.12) ? 'attaque décalée' : 'redéclenchée (note tenue)';
  else {
    const iv = sounding.map((r: any) => e.pitch - r.pitch);
    if (iv.some((d: number) => d === 12 || d === 24)) kind = 'octave au-dessus';
    else if (iv.some((d: number) => d === 19 || d === 28 || d === 31)) kind = 'harmonique 3/5';
    else if (iv.some((d: number) => d === -12)) kind = 'octave en dessous';
    else if (iv.some((d: number) => Math.abs(d) === 1)) kind = 'demi-ton voisin';
    else if (ref.some((r: any) => r.pitch === e.pitch && Math.abs(r.fin_s - e.start) < 0.3)) kind = 'queue de note';
  }
  kinds[kind] = (kinds[kind] ?? 0) + 1;
}
const med = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]?.toFixed(3);
console.log(name, 'ref', ref.length, 'est', est.length, 'FP', amps.length, kinds);
console.log(' FP amp méd', med(amps), 'dur méd', med(durs), '| TP amp méd', med(tpAmps), 'dur méd', med(tpDurs), '| biais attaque méd', med(offs));
const missed = ref.filter((_: any, i: number) => !used.has(i));
console.log(' manquées', missed.length, 'hauteur méd', med(missed.map((m: any) => m.pitch)), 'durée méd', med(missed.map((m: any) => m.fin_s - m.debut_s)));
