// Tempo, temps (battue), mesure et premier temps.

import { magnitudeSpectrogram } from './dsp';
import type { RawNote } from './basicPitch';

export const ENV_HOP = 256;
export const ENV_SR = 22050;
const FPS = ENV_SR / ENV_HOP;

/** Enveloppe d'attaques (flux spectral) du signal mono 22,05 kHz. */
export function onsetEnvelope(audio22k: Float32Array): Float32Array {
  const { frames, bins } = magnitudeSpectrogram(audio22k, 1024, ENV_HOP);
  const n = frames.length;
  const env = new Float32Array(n);
  let prev = new Float32Array(bins);
  for (let t = 0; t < n; t++) {
    const cur = new Float32Array(bins);
    let flux = 0;
    for (let k = 0; k < bins; k++) {
      cur[k] = Math.log1p(100 * frames[t][k]);
      const d = cur[k] - prev[k];
      if (d > 0) flux += d;
    }
    env[t] = t === 0 ? 0 : flux;
    prev = cur;
  }
  return normalizeEnvelope(env);
}

function normalizeEnvelope(env: Float32Array): Float32Array {
  const n = env.length;
  const out = new Float32Array(n);
  const w = Math.round(0.4 * FPS);
  // moyenne glissante
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + env[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w), b = Math.min(n, i + w + 1);
    const m = (cum[b] - cum[a]) / (b - a);
    out[i] = Math.max(0, env[i] - m);
  }
  let s = 0;
  for (let i = 0; i < n; i++) s += out[i] * out[i];
  const std = Math.sqrt(s / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) out[i] /= std;
  return out;
}

/** Ajoute à l'enveloppe audio des impulsions aux attaques des notes transcrites. */
export function addNoteOnsets(env: Float32Array, notes: RawNote[], weight = 1): Float32Array {
  const out = new Float32Array(env);
  for (const n of notes) {
    const i = Math.round(n.start * FPS);
    if (i >= 0 && i < out.length) out[i] += weight * (0.5 + n.amplitude);
  }
  // léger lissage
  const sm = new Float32Array(out.length);
  for (let i = 0; i < out.length; i++) {
    sm[i] = 0.25 * (out[i - 1] ?? 0) + 0.5 * out[i] + 0.25 * (out[i + 1] ?? 0);
  }
  return sm;
}

export interface TempoCandidate { bpm: number; score: number }

export function estimateTempo(env: Float32Array, minBpm = 45, maxBpm = 220): TempoCandidate[] {
  const n = env.length;
  const minLag = Math.floor((60 / maxBpm) * FPS), maxLag = Math.ceil((60 / minBpm) * FPS);
  const ac = new Float32Array(maxLag * 4 + 2);
  for (let lag = 1; lag < ac.length; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += env[i] * env[i - lag];
    ac[lag] = s / Math.max(1, n - lag);
  }
  const at = (lag: number) => {
    const i = Math.floor(lag), f = lag - i;
    return (ac[i] ?? 0) * (1 - f) + (ac[i + 1] ?? 0) * f;
  };
  const cands: TempoCandidate[] = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    // Peigne : le temps, ses multiples (2, 3, 4 temps) renforcent la candidature.
    const comb = at(lag) + 0.5 * at(2 * lag) + 0.25 * at(3 * lag) + 0.25 * at(4 * lag);
    const bpm = (60 * FPS) / lag;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 105) / 0.9, 2));
    cands.push({ bpm, score: comb * prior });
  }
  // maxima locaux
  const peaks: TempoCandidate[] = [];
  for (let i = 1; i < cands.length - 1; i++) {
    if (cands[i].score > cands[i - 1].score && cands[i].score >= cands[i + 1].score) {
      // interpolation parabolique sur le retard
      const lag = minLag + i;
      const y0 = cands[i - 1].score, y1 = cands[i].score, y2 = cands[i + 1].score;
      const d = y0 - 2 * y1 + y2;
      const off = d !== 0 ? (0.5 * (y0 - y2)) / d : 0;
      peaks.push({ bpm: (60 * FPS) / (lag + off), score: y1 });
    }
  }
  peaks.sort((a, b) => b.score - a.score);
  return peaks.length ? peaks : [{ bpm: 120, score: 0 }];
}

/** Suivi des temps par programmation dynamique (Ellis 2007). Renvoie les temps en secondes. */
export function trackBeats(env: Float32Array, bpm: number, tightness = 100): number[] {
  const n = env.length;
  const period = (60 / bpm) * FPS;
  const score = new Float32Array(n);
  const back = new Int32Array(n).fill(-1);
  const lo = Math.round(period / 2), hi = Math.round(period * 2);
  for (let t = 0; t < n; t++) {
    let best = -Infinity, bi = -1;
    for (let d = lo; d <= hi; d++) {
      const p = t - d;
      if (p < 0) break;
      const l = Math.log(d / period);
      const s = score[p] - tightness * l * l;
      if (s > best) { best = s; bi = p; }
    }
    if (bi >= 0 && best > 0) { score[t] = env[t] + best; back[t] = bi; }
    else score[t] = env[t];
  }
  // meilleur point d'arrivée dans la dernière période
  let end = n - 1, bestEnd = -Infinity;
  for (let t = Math.max(0, n - Math.round(period)); t < n; t++) if (score[t] > bestEnd) { bestEnd = score[t]; end = t; }
  const beats: number[] = [];
  for (let t = end; t >= 0; t = back[t]) { beats.push(t / FPS); if (back[t] < 0) break; }
  beats.reverse();
  return beats;
}

/**
 * Grille de temps régulière par morceaux : on lisse les temps suivis pour limiter la gigue
 * (une trame = 11,6 ms) tout en suivant les variations lentes de tempo.
 */
export function smoothBeats(beats: number[], window = 8): number[] {
  if (beats.length < 4) return beats;
  const out: number[] = [];
  for (let i = 0; i < beats.length; i++) {
    const a = Math.max(0, i - window), b = Math.min(beats.length - 1, i + window);
    // régression linéaire locale temps = f(index)
    let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
    for (let j = a; j <= b; j++) { sx += j; sy += beats[j]; sxx += j * j; sxy += j * beats[j]; m++; }
    const den = m * sxx - sx * sx;
    const slope = den ? (m * sxy - sx * sy) / den : 0;
    const inter = (sy - slope * sx) / m;
    out.push(inter + slope * i);
  }
  return out;
}

/** Convertit un instant (s) en position en temps (index fractionnaire dans la grille des temps). */
export function makeTimeToBeat(beats: number[]): (t: number) => number {
  const n = beats.length;
  const first = beats[1] - beats[0], last = beats[n - 1] - beats[n - 2];
  return (t: number) => {
    if (t <= beats[0]) return (t - beats[0]) / first;
    if (t >= beats[n - 1]) return n - 1 + (t - beats[n - 1]) / last;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (beats[mid] <= t) lo = mid; else hi = mid; }
    return lo + (t - beats[lo]) / (beats[lo + 1] - beats[lo]);
  };
}

export interface MeterInfo {
  /** Subdivision du temps : 2 = binaire (noire), 3 = ternaire (noire pointée). */
  subdivision: 2 | 3;
  /** Nombre de temps par mesure. */
  beatsPerMeasure: number;
  /** Index (dans la grille) du premier « premier temps ». */
  downbeat: number;
  /** Écriture, ex. « 4/4 », « 6/8 ». */
  label: string;
  numerator: number;
  denominator: number;
}

function frac(x: number): number { return x - Math.floor(x); }

/** Binaire ou ternaire : où tombent les attaques à l'intérieur des temps ? */
export function detectSubdivision(beatPositions: number[], weights: number[]): 2 | 3 {
  let bin = 0, ter = 0;
  const tol = 0.07;
  for (let i = 0; i < beatPositions.length; i++) {
    const f = frac(beatPositions[i]);
    const w = weights[i];
    const near = (x: number) => Math.abs(f - x) < tol;
    if (near(0.5) || near(0.25) || near(0.75)) bin += w;
    if (near(1 / 3) || near(2 / 3)) ter += w;
  }
  return ter > bin * 1.3 && ter > 0 ? 3 : 2;
}

interface MeterNote { beat: number; durBeats: number; pitch: number; amplitude: number }

function corr(a: Float32Array, lag: number): number {
  const n = a.length - lag;
  if (n < 4) return 0;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += a[i + lag]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma, y = a[i + lag] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/**
 * Mesure et premier temps à partir des notes.
 * – Longueur de mesure : la musique se répète de mesure en mesure (rythme, basses) ; on compare
 *   les ressemblances à 2, 3, 4 et 6 temps d'écart.
 * – Premier temps : il porte en général les basses, les notes longues et les changements d'accord.
 */
export function detectMeter(
  notes: MeterNote[],
  nBeats: number,
  subdivision: 2 | 3,
  forced?: { beatsPerMeasure?: number },
): MeterInfo {
  const res = subdivision === 3 ? 3 : 4; // cases par temps
  const first = Math.floor(Math.min(...notes.map((n) => n.beat), 0));
  const len = Math.max(8, (nBeats - first + 2) * res);
  const rhythm = new Float32Array(len), bass = new Float32Array(len);
  const pitches = notes.map((n) => n.pitch).sort((a, b) => a - b);
  const lowCut = pitches.length ? pitches[Math.floor(pitches.length * 0.2)] : 0;
  const nB = Math.ceil(len / res);
  const accent = new Float32Array(nB), chroma = Array.from({ length: nB }, () => new Float32Array(12));
  for (const n of notes) {
    const t = Math.round((n.beat - first) * res);
    if (t < 0 || t >= len) continue;
    const w = 0.3 + n.amplitude;
    rhythm[t] += w;
    if (n.pitch <= lowCut) bass[t] += w;
    const b = Math.round(n.beat - first);
    if (b >= 0 && b < nB && Math.abs(n.beat - first - b) <= 0.2) {
      accent[b] += w * Math.min(4, Math.max(0.25, n.durBeats)) * (n.pitch <= lowCut ? 2.5 : 1);
    }
    for (let k = Math.max(0, Math.floor(n.beat - first)); k < Math.min(nB, n.beat - first + Math.max(0.5, n.durBeats)); k++) chroma[k][n.pitch % 12] += w;
  }
  const sim = (lagBeats: number) => 0.5 * corr(rhythm, lagBeats * res) + 0.5 * corr(bass, lagBeats * res);
  let chosen: number;
  if (forced?.beatsPerMeasure) chosen = forced.beatsPerMeasure;
  else if (subdivision === 2) {
    const three = Math.max(sim(3), sim(6)), four = Math.max(sim(2), sim(4));
    chosen = three > four + 0.08 ? 3 : 4;
  } else {
    const s2 = sim(2), s3 = sim(3), s4 = sim(4);
    chosen = s3 > Math.max(s2, s4) + 0.1 ? 3 : s4 > s2 + 0.2 ? 4 : 2;
  }
  // Changement d'harmonie d'un temps au suivant.
  const change = new Float32Array(nB);
  for (let b = 1; b < nB; b++) {
    let d = 0, sa = 0, sb = 0;
    for (let k = 0; k < 12; k++) { sa += chroma[b][k]; sb += chroma[b - 1][k]; }
    if (sa > 0 && sb > 0) for (let k = 0; k < 12; k++) d += Math.abs(chroma[b][k] / sa - chroma[b - 1][k] / sb);
    change[b] = d;
  }
  const z = (a: Float32Array, phase: number, m: number) => {
    let mean = 0;
    for (let i = 0; i < a.length; i++) mean += a[i];
    mean /= a.length || 1;
    let on = 0, cnt = 0;
    for (let b = phase; b < a.length; b += m) { on += a[b]; cnt++; }
    return mean > 0 && cnt ? on / cnt / mean - 1 : 0;
  };
  const firstNoteBeat = Math.round(Math.min(...notes.map((n) => n.beat)) - first);
  let best = -Infinity, phase = 0;
  const detail: number[] = [];
  for (let ph = 0; ph < chosen; ph++) {
    let s = z(accent, ph, chosen) + 0.6 * z(change, ph, chosen);
    if ((((firstNoteBeat - ph) % chosen) + chosen) % chosen === 0) s += 0.25; // un morceau commence souvent sur le premier temps
    detail.push(s);
    if (s > best) { best = s; phase = ph; }
  }
  // À 4 temps, l'hésitation entre le 1er et le 3e temps est fréquente : dans le doute, on fait
  // commencer le morceau sur un premier temps.
  if (chosen === 4) {
    const fp = ((firstNoteBeat % 4) + 4) % 4;
    if ((phase + 2) % 4 === fp && detail[phase] - detail[fp] < 0.5) phase = fp;
  }
  if ((globalThis as { SOLFEGE_DEBUG?: boolean }).SOLFEGE_DEBUG) {
    console.log('   mesure: sim2..6', [2, 3, 4, 6].map((l) => sim(l).toFixed(2)).join(' '), '| phases', detail.map((d) => d.toFixed(2)).join(' '), '| 1re note', firstNoteBeat % chosen);
  }
  const numerator = subdivision === 3 ? chosen * 3 : chosen;
  const denominator = subdivision === 3 ? 8 : 4;
  return {
    subdivision,
    beatsPerMeasure: chosen,
    downbeat: (((phase + first) % chosen) + chosen) % chosen,
    label: `${numerator}/${denominator}`,
    numerator,
    denominator,
  };
}

/** Inverse de makeTimeToBeat : position en temps → instant (s). */
export function makeBeatToTime(beats: number[]): (b: number) => number {
  const n = beats.length;
  return (b: number) => {
    if (b <= 0) return beats[0] + b * (beats[1] - beats[0]);
    if (b >= n - 1) return beats[n - 1] + (b - (n - 1)) * (beats[n - 1] - beats[n - 2]);
    const i = Math.floor(b);
    return beats[i] + (b - i) * (beats[i + 1] - beats[i]);
  };
}

/** Poids d'accent des notes tombant sur chaque position `phase + k·step` (en temps). */
export function accentAt(notes: MeterNote[], phase: number, step: number, tol = 0.12): number {
  const pitches = notes.map((n) => n.pitch).sort((a, b) => a - b);
  const lowCut = pitches.length ? pitches[Math.floor(pitches.length * 0.2)] : 0;
  let acc = 0;
  for (const n of notes) {
    const r = (n.beat - phase) / step;
    if (Math.abs(r - Math.round(r)) * step > tol) continue;
    acc += (0.3 + n.amplitude) * Math.min(4, Math.max(0.25, n.durBeats)) * (n.pitch <= lowCut ? 2.5 : 1);
  }
  return acc;
}
export type { MeterNote };
