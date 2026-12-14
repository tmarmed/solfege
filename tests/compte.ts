// Essai de la pulsation comptée à voix haute : des nombres dits par une voix de synthèse (espeak-ng),
// placés sur la pulsation, suivis d'un morceau du corpus. Usage : npx tsx tests/compte.ts
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as ort from 'onnxruntime-node';
import type { OrtModule } from '../src/solfege/core/ort';
import { analyzeAudio, buildScore } from '../src/solfege/core/pipeline';

const om = ort as unknown as OrtModule;
const basicPitch = await om.InferenceSession.create(fs.readFileSync('public/models/basic-pitch.onnx'));
const models = { ort: om, basicPitch, loadDemucs: async () => om.InferenceSession.create(fs.readFileSync('node_modules/demucs/htdemucs.onnx')) };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'compte-'));

function fabriquer(mots: string[], voix: string, bpm: number, morceau: string, pause = 0, vitesse = 170): Float32Array[] {
  const d = 60 / bpm;
  const entrees: string[] = [], filtres: string[] = [];
  mots.forEach((m, i) => {
    const f = path.join(tmp, `m${i}.wav`);
    execFileSync('espeak-ng', ['-v', voix, '-s', String(vitesse), '-w', f, m]);
    entrees.push('-i', f);
    filtres.push(`[${i}:a]aresample=44100,adelay=${Math.round((0.3 + i * d) * 1000)}:all=1[a${i}]`);
  });
  entrees.push('-i', `tests/corpus/${morceau}.ogg`);
  const k = mots.length;
  filtres.push(`[${k}:a]aresample=44100,adelay=${Math.round((0.3 + k * d + pause) * 1000)}:all=1,volume=0.9[mu]`);
  const mix = `${filtres.join(';')};${mots.map((_, i) => `[a${i}]`).join('')}[mu]amix=inputs=${k + 1}:normalize=0[out]`;
  const buf = execFileSync('ffmpeg', ['-v', 'error', ...entrees, '-filter_complex', mix, '-map', '[out]', '-t', '45', '-f', 'f32le', '-ac', '2', '-ar', '44100', '-'], { maxBuffer: 1 << 30 });
  const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const l = new Float32Array(f.length / 2), r = new Float32Array(f.length / 2);
  for (let i = 0; i < l.length; i++) { l[i] = f[2 * i]; r[i] = f[2 * i + 1]; }
  return [l, r];
}

const cas: { nom: string; mots: string[]; voix: string; morceau: string; option: 'auto' | number; pause?: number; vitesse?: number }[] = [
  { nom: 'anglais 1-2-3-4', mots: ['one', 'two', 'three', 'four'], voix: 'en', morceau: '01_piano_melodie', option: 'auto' },
  { nom: 'français 4-3-2-1 (descendant)', mots: ['quatre', 'trois', 'deux', 'un'], voix: 'fr', morceau: '02_piano_deux_mains', option: 'auto' },
  // les mots arabes sont longs pour la voix de synthèse : débit accéléré pour tenir dans la pulsation
  { nom: 'arabe 1-2-3-4', mots: ['واحد', 'اثنان', 'ثلاثة', 'أربعة'], voix: 'ar', morceau: '02_piano_deux_mains', option: 'auto', vitesse: 320 },
  { nom: 'français 1-2-3 (valse)', mots: ['un', 'deux', 'trois'], voix: 'fr', morceau: '13_piano_long', option: 'auto', vitesse: 220 },
  { nom: 'anglais 1 à 8 (auto)', mots: ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'], voix: 'en', morceau: '01_piano_melodie', option: 'auto' },
  { nom: 'français 1-2-3-4 puis pause', mots: ['un', 'deux', 'trois', 'quatre'], voix: 'fr', morceau: '01_piano_melodie', option: 'auto', pause: 1.0 },
  { nom: 'sans compte (auto)', mots: [], voix: 'en', morceau: '02_piano_deux_mains', option: 'auto' },
  { nom: 'sans compte, guitare (auto)', mots: [], voix: 'en', morceau: '04_guitare_arpeges', option: 'auto' },
];
for (const c of cas) {
  const gt = JSON.parse(fs.readFileSync(`tests/corpus/${c.morceau}.json`, 'utf8'));
  const raw = await analyzeAudio({ channels: fabriquer(c.mots, c.voix, gt.bpm, c.morceau, c.pause, c.vitesse), sampleRate: 44100 }, models, 'solo');
  const s = buildScore(raw, { title: 't', instrument: 'auto', countIn: c.option });
  const L = s.layout;
  const premier = Math.min(...s.parts.flatMap((p) => p.notes.map((n) => n.start)));
  // justesse des positions (comme tests/run.ts), sur la partie du morceau présente dans l'extrait
  const ref = gt.instruments[0].notes.filter((n: any) => n.debut_s < 45 - 0.3 - c.mots.length * 60 / gt.bpm - (c.pause ?? 0) - 1).map((n: any) => ({ pitch: n.pitch, t: n.debut_temps }));
  const est = s.parts.flatMap((p) => p.notes.map((n) => ({ pitch: n.pitch, t: n.start / 4 })));
  let best = 0;
  for (let sh = -64; sh <= 64; sh++) {
    const used = new Array(est.length).fill(false); let tp = 0;
    for (const r of ref) { const i = est.findIndex((e, k) => !used[k] && e.pitch === r.pitch && Math.abs(e.t + sh * 0.25 - r.t) < 0.01); if (i >= 0) { used[i] = true; tp++; } }
    const f = est.length && ref.length ? (2 * tp) / (est.length + ref.length) : 0;
    if (f > best) best = f;
  }
  console.log(`${c.nom.padEnd(32)} compte: ${s.countIn ? `${s.countIn.count} temps, ${Math.round(60 / s.countIn.period)} bpm` : 'aucun'}`.padEnd(64), `| tempo ${Math.round(L.bpm)} (réf ${gt.bpm}) | ${L.meter.label} (réf ${gt.mesure}) | 1re note à ${premier} | notes justes ${(100 * best).toFixed(0)} %`);
}
