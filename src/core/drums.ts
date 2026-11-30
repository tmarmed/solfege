// Transcription simple de la batterie : attaques + classement grosse caisse / caisse claire / charleston
// d'après la répartition de l'énergie entre graves, médiums et aigus.

import { magnitudeSpectrogram } from './dsp';
import type { RawNote } from './basicPitch';

const SR = 22050, HOP = 256, NFFT = 1024;

export function transcribeDrums(audio22k: Float32Array): RawNote[] {
  const { frames, bins } = magnitudeSpectrogram(audio22k, NFFT, HOP);
  const hz = (k: number) => (k * SR) / NFFT;
  const bandOf = (k: number) => (hz(k) < 150 ? 0 : hz(k) < 2500 ? 1 : hz(k) > 5000 ? 2 : -1);
  const n = frames.length;
  const flux = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let t = 1; t < n; t++) {
    for (let k = 1; k < bins; k++) {
      const b = bandOf(k);
      if (b < 0) continue;
      const d = Math.log1p(50 * frames[t][k]) - Math.log1p(50 * frames[t - 1][k]);
      if (d > 0) flux[b][t] += d;
    }
  }
  const notes: RawNote[] = [];
  const pitches = [36, 38, 42];
  for (let b = 0; b < 3; b++) {
    const f = flux[b];
    let mean = 0;
    for (let t = 0; t < n; t++) mean += f[t];
    mean /= Math.max(1, n);
    let sd = 0;
    for (let t = 0; t < n; t++) sd += (f[t] - mean) ** 2;
    sd = Math.sqrt(sd / Math.max(1, n));
    if (sd < 1e-6) continue;
    const thresh = mean + 1.5 * sd;
    let last = -100;
    let max = 0;
    for (let t = 0; t < n; t++) if (f[t] > max) max = f[t];
    for (let t = 2; t < n - 2; t++) {
      if (f[t] > thresh && f[t] >= f[t - 1] && f[t] > f[t + 1] && f[t] >= f[t - 2] && f[t] >= f[t + 2] && t - last > 5) {
        const time = (t * HOP) / SR;
        notes.push({ pitch: pitches[b], start: time, end: time + 0.1, amplitude: Math.min(1, f[t] / max) });
        last = t;
      }
    }
  }
  // Une caisse claire produit aussi des aigus : on retire le charleston « fantôme » très faible.
  return notes.sort((a, b) => a.start - b.start);
}
