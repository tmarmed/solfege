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

/**
 * Mesure et premier temps à partir des notes : les premiers temps portent en général les notes
 * graves, longues et les accords les plus fournis.
 */
export function detectMeter(
  notes: { beat: number; durBeats: number; pitch: number; amplitude: number }[],
  nBeats: number,
  subdivision: 2 | 3,
  forced?: { beatsPerMeasure?: number },
): MeterInfo {
  const accent = new Float32Array(Math.max(1, nBeats + 1));
  const pitches = notes.map((n) => n.pitch).sort((a, b) => a - b);
  const lowCut = pitches.length ? pitches[Math.floor(pitches.length * 0.25)] : 0;
  for (const n of notes) {
    const b = Math.round(n.beat);
    if (b < 0 || b >= accent.length) continue;
    if (Math.abs(n.beat - b) > 0.2) continue;
    let w = (0.3 + n.amplitude) * Math.min(4, Math.max(0.25, n.durBeats));
    if (n.pitch <= lowCut) w *= 2.5;
    accent[b] += w;
  }
  const mean = accent.reduce((a, b) => a + b, 0) / accent.length;
  const scoreFor = (m: number) => {
    let best = -Infinity, phase = 0;
    for (let ph = 0; ph < m; ph++) {
      let on = 0, cnt = 0;
      for (let b = ph; b < accent.length; b += m) { on += accent[b]; cnt++; }
      const s = cnt ? on / cnt - mean : -Infinity;
      if (s > best) { best = s; phase = ph; }
    }
    return { score: mean > 0 ? best / mean : 0, phase };
  };
  const candidates = forced?.beatsPerMeasure ? [forced.beatsPerMeasure] : subdivision === 3 ? [2, 3, 4] : [3, 4];
  let chosen = candidates[0], chosenRes = scoreFor(candidates[0]);
  if (!forced?.beatsPerMeasure) {
    if (subdivision === 2) {
      const r3 = scoreFor(3), r4 = scoreFor(4), r2 = scoreFor(2);
      // 4/4 par défaut ; 3/4 seulement si nettement plus marqué que 2 et 4.
      if (r3.score > Math.max(r4.score, r2.score) * 1.25 + 0.05) { chosen = 3; chosenRes = r3; }
      else { chosen = 4; chosenRes = r4; }
    } else {
      const r2 = scoreFor(2), r3 = scoreFor(3), r4 = scoreFor(4);
      chosen = 2; chosenRes = r2;
      if (r3.score > Math.max(r2.score, r4.score) * 1.25 + 0.05) { chosen = 3; chosenRes = r3; }
      else if (r4.score > r2.score * 1.15 + 0.05) { chosen = 4; chosenRes = r4; }
    }
  }
  const numerator = subdivision === 3 ? chosen * 3 : chosen;
  const denominator = subdivision === 3 ? 8 : 4;
  return {
    subdivision,
    beatsPerMeasure: chosen,
    downbeat: chosenRes.phase,
    label: `${numerator}/${denominator}`,
    numerator,
    denominator,
  };
}
