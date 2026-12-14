// Fabrique les exemples du mode démo (public/exemples/) : les morceaux du corpus, analysés comme le
// ferait l'application (mode automatique), avec leurs partitions MusicXML et MIDI.
// Usage : npx tsx tests/exemples.ts        (les PDF sont fabriqués à la demande dans le navigateur)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-node';
import { toMidi } from '../src/solfege/core/midi';
import { toMusicXml } from '../src/solfege/core/musicxml';
import type { OrtModule } from '../src/solfege/core/ort';
import { analyzeAudio, buildScore } from '../src/solfege/core/pipeline';
import type { RawAnalysis } from '../src/solfege/core/pipeline';

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const corpus = path.join(root, 'tests/corpus'), out = path.join(root, 'public/exemples'), cacheDir = path.join(root, 'tests/out');
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });
const om = ort as unknown as OrtModule;
const basicPitch = await om.InferenceSession.create(fs.readFileSync(path.join(root, 'public/models/basic-pitch.onnx')));
let demucs: Awaited<ReturnType<OrtModule['InferenceSession']['create']>> | null = null;
const models = { ort: om, basicPitch, loadDemucs: async () => (demucs ??= await om.InferenceSession.create(fs.readFileSync(path.join(root, 'node_modules/demucs/htdemucs.onnx')))) };
function decode(file: string): Float32Array[] {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', '44100', '-'], { maxBuffer: 1 << 30 });
  const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const l = new Float32Array(f.length / 2), r = new Float32Array(f.length / 2);
  for (let i = 0; i < l.length; i++) { l[i] = f[2 * i]; r[i] = f[2 * i + 1]; }
  return [l, r];
}
const clean = (s: string) => s.replace(/[\\/:*?"<>|«»]+/g, ' ').replace(/\s+/g, ' ').trim();
const names: string[] = JSON.parse(fs.readFileSync(path.join(corpus, 'index.json'), 'utf8'));
const index: unknown[] = [];
for (const [i, name] of names.entries()) {
  const gt = JSON.parse(fs.readFileSync(path.join(corpus, `${name}.json`), 'utf8'));
  const cache = path.join(cacheDir, `${name}.exemple.raw.json`);
  let raw: RawAnalysis;
  if (fs.existsSync(cache) && !process.argv.includes('--fresh')) raw = JSON.parse(fs.readFileSync(cache, 'utf8'));
  else { raw = await analyzeAudio({ channels: decode(path.join(corpus, `${name}.ogg`)), sampleRate: 44100 }, models, 'auto'); fs.writeFileSync(cache, JSON.stringify(raw)); }
  const court = clean(String(gt.titre).split(' — ')[0]).slice(0, 60);
  const score = buildScore(raw, { title: court, instrument: 'auto' });
  const L = score.layout;
  const id = `exemple-${name}`;
  const contenus: Record<string, { xml?: string; midi?: string; part?: string }> = {};
  const fichiers: { name: string; kind: string; instrument?: string; fileId: string }[] = [{ name: `${name}.ogg`, kind: 'audio', fileId: `${id}|audio|${name}.ogg` }];
  const cibles: { partId?: string; nom: string; instrument?: string }[] = score.parts.map((p) => ({ partId: p.id, nom: `${court} - ${p.name}`, instrument: p.name }));
  if (score.parts.length > 1) cibles.unshift({ nom: `${court} - Conducteur` });
  for (const c of cibles) {
    contenus[c.nom] = { xml: toMusicXml(score, c.partId), midi: Buffer.from(toMidi(score, c.partId)).toString('base64') };
    for (const [ext, kind] of [['pdf', 'pdf'], ['musicxml', 'musicxml'], ['mid', 'midi']] as const) {
      fichiers.push({ name: `${c.nom}.${ext}`, kind, instrument: c.instrument, fileId: `${id}|${kind}|${c.nom}` });
    }
  }
  fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(contenus));
  index.push({
    id,
    titre: `Exemple ${i + 1} — ${gt.titre}`,
    date: new Date(Date.UTC(2026, 10, 30, 20, 0, 0) - i * 60000).toISOString(),
    statut: 'termine',
    dureeSecondes: Math.round(raw.durationSeconds),
    tempo: Math.round(L.unitsPerBeat === 6 ? L.bpm * 1.5 : L.bpm),
    tonalite: L.key.label,
    mesure: L.meter.label,
    instruments: score.parts.map((p) => p.name),
    fichiers,
  });
  console.log(name, '→', score.parts.map((p) => p.name).join(', '), L.meter.label, L.key.label);
}
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index));
