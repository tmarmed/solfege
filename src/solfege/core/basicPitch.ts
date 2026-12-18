// Transcription audio → notes avec le modèle Basic Pitch (Spotify, licence Apache 2.0),
// exécuté par ONNX Runtime. Le découpage en fenêtres et la création des notes reprennent
// l'implémentation de référence (basic_pitch/inference.py et note_creation.py).

import type { OrtModule, OrtSession, Progress } from '../../socle/ia/ort';

export const BP_SAMPLE_RATE = 22050;
const FFT_HOP = 256;
const N_SAMPLES = 43844; // 2 s − 256
const N_OVERLAP_FRAMES = 30;
const OVERLAP_LEN = N_OVERLAP_FRAMES * FFT_HOP; // 7680
const HOP_SIZE = N_SAMPLES - OVERLAP_LEN; // 36164
const FRAMES_PER_WINDOW = 172;
const KEPT = FRAMES_PER_WINDOW - N_OVERLAP_FRAMES; // 142
export const N_PITCH = 88;
export const MIDI_OFFSET = 21;

export interface Activations {
  nFrames: number;
  /** nFrames × 88 : probabilité que la note sonne. */
  frames: Float32Array;
  /** nFrames × 88 : probabilité d'attaque. */
  onsets: Float32Array;
}

export interface RawNote {
  pitch: number;
  start: number; // secondes
  end: number;
  amplitude: number; // 0..1
  /** Force de l'attaque détectée par le modèle (0 si la note vient seulement de l'énergie tenue). */
  onset?: number;
}

/** Temps (s) du début de la trame i. */
export function frameTime(i: number): number {
  const w = Math.floor(i / KEPT);
  const local = i - w * KEPT;
  return (w * HOP_SIZE + local * FFT_HOP) / BP_SAMPLE_RATE;
}

export async function runBasicPitch(
  ort: OrtModule,
  session: OrtSession,
  audio22k: Float32Array,
  onProgress?: Progress,
): Promise<Activations> {
  const padded = new Float32Array(OVERLAP_LEN / 2 + audio22k.length);
  padded.set(audio22k, OVERLAP_LEN / 2);
  const nWindows = Math.max(1, Math.ceil(padded.length / HOP_SIZE));
  const nFramesTotal = Math.floor(audio22k.length * (BP_SAMPLE_RATE / FFT_HOP / BP_SAMPLE_RATE));
  const allFrames = new Float32Array(nWindows * KEPT * N_PITCH);
  const allOnsets = new Float32Array(nWindows * KEPT * N_PITCH);
  const noteName = session.outputNames.find((n) => n.endsWith(':1')) ?? session.outputNames[1];
  const onsetName = session.outputNames.find((n) => n.endsWith(':2')) ?? session.outputNames[0];
  const buf = new Float32Array(N_SAMPLES);
  for (let w = 0; w < nWindows; w++) {
    buf.fill(0);
    const start = w * HOP_SIZE;
    buf.set(padded.subarray(start, Math.min(padded.length, start + N_SAMPLES)));
    const input = new ort.Tensor('float32', buf.slice(), [1, N_SAMPLES, 1]);
    const res = await session.run({ [session.inputNames[0]]: input });
    const note = res[noteName].data;
    const onset = res[onsetName].data;
    const off = (N_OVERLAP_FRAMES / 2) * N_PITCH;
    allFrames.set(note.subarray(off, off + KEPT * N_PITCH), w * KEPT * N_PITCH);
    allOnsets.set(onset.subarray(off, off + KEPT * N_PITCH), w * KEPT * N_PITCH);
    onProgress?.((w + 1) / nWindows);
  }
  const nFrames = Math.min(nFramesTotal, nWindows * KEPT);
  return {
    nFrames,
    frames: allFrames.subarray(0, nFrames * N_PITCH),
    onsets: allOnsets.subarray(0, nFrames * N_PITCH),
  };
}

export interface NoteOptions {
  onsetThresh?: number;
  frameThresh?: number;
  /** Durée minimale d'une note, en trames (11 ≈ 128 ms). */
  minNoteLen?: number;
  inferOnsets?: boolean;
  minMidi?: number;
  maxMidi?: number;
  melodiaTrick?: boolean;
  energyTol?: number;
}

export function activationsToNotes(act: Activations, opts: NoteOptions = {}): RawNote[] {
  const {
    onsetThresh = 0.5,
    frameThresh = 0.3,
    minNoteLen = 11,
    inferOnsets = true,
    minMidi = 21,
    maxMidi = 108,
    melodiaTrick = true,
    energyTol = 11,
  } = opts;
  const T = act.nFrames;
  const P = N_PITCH;
  if (T < 3) return [];
  const frames = new Float32Array(act.frames);
  let onsets = new Float32Array(act.onsets);
  const lo = Math.max(0, minMidi - MIDI_OFFSET), hi = Math.min(P - 1, maxMidi - MIDI_OFFSET);
  for (let t = 0; t < T; t++) {
    for (let p = 0; p < P; p++) {
      if (p < lo || p > hi) { frames[t * P + p] = 0; onsets[t * P + p] = 0; }
    }
  }
  if (inferOnsets) {
    // Attaques déduites des hausses brusques d'énergie (différences à 1 et 2 trames).
    const diff = new Float32Array(T * P);
    let maxOn = 0, maxDiff = 0;
    for (let i = 0; i < onsets.length; i++) if (onsets[i] > maxOn) maxOn = onsets[i];
    for (let t = 2; t < T; t++) {
      for (let p = 0; p < P; p++) {
        const f = frames[t * P + p];
        const d1 = f - frames[(t - 1) * P + p];
        const d2 = f - frames[(t - 2) * P + p];
        const d = Math.max(0, Math.min(d1, d2));
        diff[t * P + p] = d;
        if (d > maxDiff) maxDiff = d;
      }
    }
    if (maxDiff > 0) {
      const k = maxOn / maxDiff;
      const merged = new Float32Array(T * P);
      for (let i = 0; i < merged.length; i++) merged[i] = Math.max(onsets[i], diff[i] * k);
      onsets = merged;
    }
  }
  // Maxima locaux (dans le temps) des attaques au-dessus du seuil, parcourus à rebours.
  const peaks: number[] = [];
  for (let t = 1; t < T - 1; t++) {
    for (let p = 0; p < P; p++) {
      const v = onsets[t * P + p];
      if (v >= onsetThresh && v > onsets[(t - 1) * P + p] && v > onsets[(t + 1) * P + p]) peaks.push(t * P + p);
    }
  }
  const remaining = new Float32Array(frames);
  const notes: { s: number; e: number; p: number; a: number; o: number }[] = [];
  const rawOnsets = act.onsets;
  const meanAmp = (s: number, e: number, p: number) => {
    let acc = 0;
    for (let t = s; t < e; t++) acc += frames[t * P + p];
    return acc / Math.max(1, e - s);
  };
  for (let n = peaks.length - 1; n >= 0; n--) {
    const s = Math.floor(peaks[n] / P), p = peaks[n] % P;
    if (s >= T - 1) continue;
    let i = s + 1, k = 0;
    while (i < T - 1 && k < energyTol) {
      if (remaining[i * P + p] < frameThresh) k++; else k = 0;
      i++;
    }
    i -= k;
    if (i - s <= minNoteLen) continue;
    for (let t = s; t < i; t++) {
      remaining[t * P + p] = 0;
      if (p < P - 1) remaining[t * P + p + 1] = 0;
      if (p > 0) remaining[t * P + p - 1] = 0;
    }
    notes.push({ s, e: i, p, a: meanAmp(s, i, p), o: Math.max(rawOnsets[s * P + p], rawOnsets[Math.max(0, s - 1) * P + p], rawOnsets[Math.min(T - 1, s + 1) * P + p]) });
  }
  if (melodiaTrick) {
    for (let guard = 0; guard < 20000; guard++) {
      let best = frameThresh, bi = -1;
      for (let i = 0; i < remaining.length; i++) if (remaining[i] > best) { best = remaining[i]; bi = i; }
      if (bi < 0) break;
      const mid = Math.floor(bi / P), p = bi % P;
      remaining[bi] = 0;
      const clear = (t: number) => {
        remaining[t * P + p] = 0;
        if (p < P - 1) remaining[t * P + p + 1] = 0;
        if (p > 0) remaining[t * P + p - 1] = 0;
      };
      let i = mid + 1, k = 0;
      while (i < T - 1 && k < energyTol) {
        if (remaining[i * P + p] < frameThresh) k++; else k = 0;
        clear(i);
        i++;
      }
      const e = i - 1 - k;
      i = mid - 1; k = 0;
      while (i > 0 && k < energyTol) {
        if (remaining[i * P + p] < frameThresh) k++; else k = 0;
        clear(i);
        i--;
      }
      const s = i + 1 + k;
      if (e - s <= minNoteLen) continue;
      notes.push({ s, e, p, a: meanAmp(s, e, p), o: 0 });
    }
  }
  return notes
    .map((n) => ({ pitch: n.p + MIDI_OFFSET, start: frameTime(n.s), end: frameTime(n.e), amplitude: n.a, onset: n.o }))
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}
