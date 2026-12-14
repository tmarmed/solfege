// Banc d'essai : fait tourner l'analyse sur le corpus (tests/corpus) et compare à la vérité terrain.
// Usage : npx tsx tests/run.ts [nom…] [--mode auto|solo|groupe] [--xml]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-node';
import { analyzeAudio, buildScore, TUNE } from '../src/solfege/core/pipeline';
if (process.env.SOLFEGE_TUNE) Object.assign(TUNE, JSON.parse(process.env.SOLFEGE_TUNE));
import type { RawAnalysis, SeparationMode } from '../src/solfege/core/pipeline';
import { toMusicXml } from '../src/solfege/core/musicxml';
import { toMidi } from '../src/solfege/core/midi';
import type { OrtModule } from '../src/solfege/core/ort';

const root = path.dirname(new URL(import.meta.url).pathname);
const corpus = path.join(root, 'corpus');
const outDir = path.join(root, 'out');
fs.mkdirSync(outDir, { recursive: true });
const args = process.argv.slice(2);
const modeIdx = args.indexOf('--mode');
const mode = (modeIdx >= 0 ? args[modeIdx + 1] : 'auto') as SeparationMode;
const fresh = args.includes('--fresh');
if (args.includes('--debug')) (globalThis as { SOLFEGE_DEBUG?: boolean }).SOLFEGE_DEBUG = true;
const names = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--mode');
const all: string[] = names.length ? names : JSON.parse(fs.readFileSync(path.join(corpus, 'index.json'), 'utf8'));

function decode(file: string): Float32Array[] {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', '44100', '-'], { maxBuffer: 1 << 30 });
  const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const l = new Float32Array(f.length / 2), r = new Float32Array(f.length / 2);
  for (let i = 0; i < l.length; i++) { l[i] = f[2 * i]; r[i] = f[2 * i + 1]; }
  return [l, r];
}

interface GtNote { pitch: number; debut_s: number; fin_s: number; debut_temps: number; duree_temps: number }
function f1(ref: { pitch: number; t: number }[], est: { pitch: number; t: number }[], tol: number) {
  const used = new Array(est.length).fill(false);
  let tp = 0;
  for (const r of ref) {
    let best = -1, bd = tol;
    for (let i = 0; i < est.length; i++) {
      if (used[i] || est[i].pitch !== r.pitch) continue;
      const d = Math.abs(est[i].t - r.t);
      if (d <= bd) { bd = d; best = i; }
    }
    if (best >= 0) { used[best] = true; tp++; }
  }
  const p = est.length ? tp / est.length : 0, rc = ref.length ? tp / ref.length : 0;
  return { p, r: rc, f: p + rc ? (2 * p * rc) / (p + rc) : 0 };
}
const pct = (x: number) => (100 * x).toFixed(0).padStart(3);

const ortMod = ort as unknown as OrtModule;
const basicPitch = await ortMod.InferenceSession.create(fs.readFileSync(path.join(root, '../public/models/basic-pitch.onnx')));
let demucs: Awaited<ReturnType<OrtModule['InferenceSession']['create']>> | null = null;
const models = {
  ort: ortMod,
  basicPitch,
  loadDemucs: async () => (demucs ??= await ortMod.InferenceSession.create(fs.readFileSync(path.join(root, '../node_modules/demucs/htdemucs.onnx')))),
};

const rows: string[] = [];
for (const name of all) {
  const gt = JSON.parse(fs.readFileSync(path.join(corpus, `${name}.json`), 'utf8'));
  const cache = path.join(outDir, `${name}.${mode}.raw.json`);
  let raw: RawAnalysis;
  const t0 = Date.now();
  if (!fresh && fs.existsSync(cache)) raw = JSON.parse(fs.readFileSync(cache, 'utf8'));
  else {
    raw = await analyzeAudio({ channels: decode(path.join(corpus, `${name}.ogg`)), sampleRate: 44100 }, models, mode);
    fs.writeFileSync(cache, JSON.stringify(raw));
  }
  const secs = (Date.now() - t0) / 1000;
  if (raw.tatum && args.includes('--debug')) console.log('   tatum', JSON.stringify(raw.tatum));
  const score = buildScore(raw, { title: gt.titre, instrument: 'auto' });
  fs.writeFileSync(path.join(outDir, `${name}.musicxml`), toMusicXml(score));
  fs.writeFileSync(path.join(outDir, `${name}.mid`), toMidi(score));

  // 1) Notes brutes (hauteur + attaque à 50 ms), instruments à hauteur confondus
  const gtPitched: GtNote[] = gt.instruments.filter((i: { percussion: boolean }) => !i.percussion).flatMap((i: { notes: GtNote[] }) => i.notes);
  const estRaw = raw.tracks.filter((t) => t.source !== 'drums').flatMap((t) => t.notes);
  const rawF = f1(gtPitched.map((n) => ({ pitch: n.pitch, t: n.debut_s })), estRaw.map((n) => ({ pitch: n.pitch, t: n.start })), 0.05);
  // 2) Partition : positions en noires, à un décalage constant près (multiple de la double croche)
  const quarterPerUnit = 0.25;
  const estQ = score.parts.filter((p) => p.family !== 'batterie').flatMap((p) => p.notes.map((n) => ({ pitch: n.pitch, t: n.start * quarterPerUnit })));
  const refQ = gtPitched.map((n) => ({ pitch: n.pitch, t: n.debut_temps }));
  let bestQ = { p: 0, r: 0, f: 0 }, bestShift = 0;
  for (let s = -64; s <= 64; s++) {
    const r = f1(refQ, estQ.map((n) => ({ pitch: n.pitch, t: n.t + s * 0.25 })), 0.01);
    if (r.f > bestQ.f) { bestQ = r; bestShift = s; }
  }
  const L = score.layout;
  const firstQ = Math.min(...score.parts.flatMap((p) => p.notes.map((n) => n.start)));
  const toBar = (((L.firstMeasureUnits - firstQ) % L.unitsPerMeasure) + L.unitsPerMeasure) % L.unitsPerMeasure;
  const gtFirst = Math.min(...gt.instruments.flatMap((i: { notes: GtNote[] }) => i.notes.map((n) => n.debut_temps)));
  const [gn, gd] = gt.mesure.split('/').map(Number);
  const gtBar = (gn * 16) / gd;
  const gtToBar = ((((gt.anacrouse_temps - gtFirst) * 4) % gtBar) + gtBar) % gtBar;
  const quarterBpm = L.unitsPerBeat === 6 ? L.bpm * 1.5 : L.bpm;
  const fams = score.parts.map((p) => p.family).join('+');
  let hands = '';
  const pianoPart = score.parts.find((p) => p.family === 'piano' && p.staves.length === 2);
  const gtPiano = gt.instruments.find((i: { famille: string; notes: { portee?: number }[] }) => i.famille === 'piano' && i.notes[0]?.portee);
  if (pianoPart && gtPiano) {
    const inRight = new Set(pianoPart.staves[0].events.flatMap((e) => e.pitches.map((p) => `${p}:${e.start}`)));
    const inLeft = new Set(pianoPart.staves[1].events.flatMap((e) => e.pitches.map((p) => `${p}:${e.start}`)));
    let ok = 0, tot = 0;
    for (const n of gtPiano.notes as (GtNote & { portee: number })[]) {
      const k = `${n.pitch}:${Math.round(n.debut_temps * 4) - bestShift + (L.firstMeasureUnits < L.unitsPerMeasure ? 0 : 0)}`;
      const r = inRight.has(k), l = inLeft.has(k);
      if (!r && !l) continue;
      tot++;
      if ((n.portee === 1 && r) || (n.portee === 2 && l)) ok++;
    }
    hands = ` mains ${tot ? pct(ok / tot) : '  ?'}% (${tot})`;
  }
  rows.push(
    `${name.padEnd(30)} notes F=${pct(rawF.f)} (P${pct(rawF.p)} R${pct(rawF.r)})  partition F=${pct(bestQ.f)} (P${pct(bestQ.p)} R${pct(bestQ.r)}) déc=${bestShift}` +
      `  | tempo ${quarterBpm.toFixed(0)} (réf ${gt.bpm})  mesure ${L.meter.label} (réf ${gt.mesure})  ton ${L.key.english} (réf ${gt.tonalite})  1re barre dans ${toBar} (réf ${gtToBar})` +
      `  | ${raw.separated ? 'séparé' : 'solo'} ${fams}${hands} ${raw.stemEnergy ? Object.entries(raw.stemEnergy).map(([k, v]) => k[0] + pct(v)).join(' ') : ''} ${secs.toFixed(0)}s`,
  );
  console.log(rows[rows.length - 1]);
}
fs.writeFileSync(path.join(outDir, `resume.${mode}.txt`), rows.join('\n') + '\n');
