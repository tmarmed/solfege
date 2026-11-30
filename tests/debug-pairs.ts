import fs from 'node:fs';
const mode = 'solo';
const rows: string[] = [];
for (const name of process.argv.slice(2)) {
  const gt = JSON.parse(fs.readFileSync(`tests/corpus/${name}.json`, 'utf8'));
  const raw = JSON.parse(fs.readFileSync(`tests/out/${name}.${mode}.raw.json`, 'utf8'));
  const ref = gt.instruments.filter((i: any) => !i.percussion).flatMap((i: any) => i.notes);
  const est = raw.tracks.flatMap((t: any) => t.notes).sort((a: any, b: any) => a.start - b.start);
  const used = new Set<number>();
  for (const e of est) {
    let hit = -1;
    ref.forEach((r: any, i: number) => { if (!used.has(i) && r.pitch === e.pitch && Math.abs(r.debut_s - e.start) <= 0.05 && hit < 0) hit = i; });
    e.tp = hit >= 0; if (hit >= 0) used.add(hit);
  }
  for (let i = 0; i < est.length; i++) {
    const e = est[i];
    // partenaire harmonique simultané
    let harm = '';
    for (const o of est) {
      if (o === e || Math.abs(o.start - e.start) > 0.06) continue;
      const d = e.pitch - o.pitch;
      if ([12, 19, 24, 28, -12, -24].includes(d)) harm += ` h${d}:${(e.amplitude / o.amplitude).toFixed(2)}:${((e.end - e.start) / (o.end - o.start)).toFixed(2)}`;
    }
    // même hauteur encore en train de sonner (redéclenchement)
    let re = '';
    for (let j = i - 1; j >= 0 && e.start - est[j].start < 4; j--) {
      const o = est[j];
      if (o.pitch === e.pitch) { re = ` re gap=${(e.start - o.end).toFixed(2)} prevAmp=${o.amplitude.toFixed(2)}`; break; }
    }
    rows.push(`${e.tp ? 'TP' : 'FP'} ${name.slice(0, 2)} p${e.pitch} a=${e.amplitude.toFixed(2)} o=${(e.onset ?? 0).toFixed(2)} d=${(e.end - e.start).toFixed(2)}${harm}${re}`);
  }
}
fs.writeFileSync('tests/out/pairs.txt', rows.join('\n'));
