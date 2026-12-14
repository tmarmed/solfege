// Cas limites : silence, extrait très court, bruit, mono basse qualité. Rien ne doit planter sans message clair.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import * as ort from 'onnxruntime-node';
import { analyzeAudio, buildScore } from '../src/solfege/core/pipeline';
import { toMusicXml } from '../src/solfege/core/musicxml';
import { toMidi } from '../src/solfege/core/midi';
import type { OrtModule } from '../src/solfege/core/ort';

const om = ort as unknown as OrtModule;
const basicPitch = await om.InferenceSession.create(fs.readFileSync('public/models/basic-pitch.onnx'));
const models = { ort: om, basicPitch, loadDemucs: async () => om.InferenceSession.create(fs.readFileSync('node_modules/demucs/htdemucs.onnx')) };
function ff(args: string[], rate: number, ch: number): Float32Array[] {
  const buf = execFileSync('ffmpeg', ['-v', 'error', ...args, '-f', 'f32le', '-ac', String(ch), '-ar', String(rate), '-'], { maxBuffer: 1 << 30 });
  const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const out = Array.from({ length: ch }, () => new Float32Array(f.length / ch));
  for (let i = 0; i < f.length; i++) out[i % ch][Math.floor(i / ch)] = f[i];
  return out;
}
const cases: [string, Float32Array[], number, 'solo' | 'auto'][] = [
  ['silence 5 s', ff(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '5'], 44100, 2), 44100, 'solo'],
  ['silence 5 s (auto)', ff(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '5'], 44100, 2), 44100, 'auto'],
  ['note seule 1,5 s', ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5'], 44100, 2), 44100, 'solo'],
  ['0,3 s', ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.3'], 44100, 1), 44100, 'solo'],
  ['bruit 10 s', ff(['-f', 'lavfi', '-i', 'anoisesrc=d=10:c=pink:a=0.3'], 44100, 2), 44100, 'solo'],
  ['mono 8 kHz', ff(['-i', 'tests/corpus/01_piano_melodie.ogg'], 8000, 1), 8000, 'solo'],
  ['48 kHz stéréo', ff(['-i', 'tests/corpus/02_piano_deux_mains.ogg'], 48000, 2), 48000, 'solo'],
  ['extrait 4 s (auto)', ff(['-t', '4', '-i', 'tests/corpus/08_trio_basse_batterie_piano.ogg'], 44100, 2), 44100, 'auto'],
];
for (const [name, channels, sampleRate, mode] of cases) {
  try {
    const raw = await analyzeAudio({ channels, sampleRate }, models, mode);
    const n = raw.tracks.reduce((a, t) => a + t.notes.length, 0);
    if (!n) { console.log(name.padEnd(22), '→ aucune note (message attendu dans l’application)'); continue; }
    const score = buildScore(raw, { title: name, instrument: 'auto' });
    const xml = toMusicXml(score), mid = toMidi(score);
    console.log(name.padEnd(22), '→', n, 'notes,', score.parts.map((p) => p.name).join('+'), score.layout.meter.label, Math.round(score.layout.bpm), 'bpm,', score.layout.nMeasures, 'mesures, xml', xml.length, 'midi', mid.length);
  } catch (e) {
    console.log(name.padEnd(22), '→ ERREUR', e instanceof Error ? e.stack?.split('\n').slice(0, 3).join(' | ') : e);
  }
}
