// Chaîne complète : audio → (séparation) → notes → tempo, mesure, tonalité → partition.

import { activationsToNotes, BP_SAMPLE_RATE, runBasicPitch } from './basicPitch';
import type { NoteOptions, RawNote } from './basicPitch';
import { resample, rms, toMono } from './dsp';
import { transcribeDrums } from './drums';
import { detectKey } from './key';
import type { OrtModule, OrtSession, Progress } from './ort';
import { addNoteOnsets, detectMeter, detectSubdivision, estimateTempo, makeTimeToBeat, onsetEnvelope, smoothBeats, trackBeats } from './rhythm';
import type { MeterInfo } from './rhythm';
import { chooseGrid, FAMILY_LABEL, monophonic, quantizeNotes, splitHands, toStaffEvents, unitsPerBeat } from './score';
import type { Family, PartScore, QNote, Score, ScoreLayout } from './score';
import { DEMUCS_SR, separate } from './separation';
import type { Stems } from './separation';

export interface AnalyzeInput {
  /** Canaux audio (1 ou 2). */
  channels: Float32Array[];
  sampleRate: number;
}

export type SeparationMode = 'auto' | 'solo' | 'groupe';
export type InstrumentChoice = 'auto' | 'piano' | 'guitare';

export interface Models {
  ort: OrtModule;
  basicPitch: OrtSession;
  /** Chargé seulement si nécessaire (modèle lourd). */
  loadDemucs: () => Promise<OrtSession>;
}

export interface RawTrack {
  source: 'mix' | 'other' | 'bass' | 'vocals' | 'drums';
  notes: RawNote[];
}

/** Résultat de l'écoute (la partie longue). On peut refaire la mise en partition sans la relancer. */
export interface RawAnalysis {
  durationSeconds: number;
  separated: boolean;
  tracks: RawTrack[];
  /** Instants des temps (s). */
  beats: number[];
  stemEnergy?: Record<string, number>;
}

export interface ScoreOptions {
  title: string;
  instrument: InstrumentChoice;
  /** Forcer la mesure (temps par mesure), sinon détection. */
  beatsPerMeasure?: number;
  /** Décalage manuel du premier temps, en temps (0 = détection). */
  downbeatShift?: number;
}

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

function stemTo22k(stem: Float32Array[]): Float32Array {
  return resample(toMono(stem), DEMUCS_SR, BP_SAMPLE_RATE);
}

function energy(x: Float32Array[]): number {
  let s = 0;
  for (const ch of x) { const r = rms(ch); s += r * r; }
  return s;
}

/** Extrait le plus fort du morceau, pour sonder s'il y a plusieurs instruments. */
function loudestExcerpt(channels: Float32Array[], seconds: number): Float32Array[] {
  const len = Math.min(channels[0].length, Math.round(seconds * DEMUCS_SR));
  const total = channels[0].length;
  if (total <= len) return channels;
  const hop = Math.round(DEMUCS_SR * 2);
  let best = 0, bestE = -1;
  for (let s = 0; s + len <= total; s += hop) {
    let e = 0;
    for (let i = s; i < s + len; i += 64) e += channels[0][i] * channels[0][i];
    if (e > bestE) { bestE = e; best = s; }
  }
  return channels.map((c) => c.subarray(best, best + len));
}

function ghostFilter(input: RawNote[]): RawNote[] {
  // Réglé sur le corpus de test (tests/debug-pairs.ts) :
  // 1) notes très faibles ou sans attaque détectée : presque toujours fausses ;
  let notes = input.filter((n) => n.amplitude >= 0.38 && (n.onset ?? 1) > 0.0001);
  // 2) note « redéclenchée » : même hauteur qui repart sans vraie attaque alors que la précédente
  //    sonne encore → on prolonge la précédente ;
  notes.sort((a, b) => a.start - b.start);
  const last = new Map<number, RawNote>();
  const merged: RawNote[] = [];
  for (const n of notes) {
    const prev = last.get(n.pitch);
    if (prev && n.start - prev.end < 0.05 && (n.onset ?? 1) < 0.7) { prev.end = Math.max(prev.end, n.end); continue; }
    const c = { ...n };
    last.set(n.pitch, c);
    merged.push(c);
  }
  notes = merged;
  // 3) « fantômes » harmoniques : octave / douzième au-dessus, ou octave en dessous, en même temps
  //    qu'une note nettement plus forte.
  const keep: RawNote[] = [];
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    let ghost = false;
    for (let j = i - 1; j >= 0 && n.start - notes[j].start < 0.06; j--) if (isGhostOf(n, notes[j])) { ghost = true; break; }
    if (!ghost) for (let j = i + 1; j < notes.length && notes[j].start - n.start < 0.06; j++) if (isGhostOf(n, notes[j])) { ghost = true; break; }
    if (!ghost) keep.push(n);
  }
  return keep;
}
function isGhostOf(n: RawNote, base: RawNote): boolean {
  const d = n.pitch - base.pitch;
  if (d === -12 || d === -24) return n.amplitude < base.amplitude * 0.85;
  if (d !== 12 && d !== 19 && d !== 24 && d !== 28) return false;
  return n.amplitude < base.amplitude * 0.55;
}

async function transcribe(models: Models, audio22k: Float32Array, opts: NoteOptions, onProgress?: Progress): Promise<RawNote[]> {
  const act = await runBasicPitch(models.ort, models.basicPitch, audio22k, onProgress);
  const notes = activationsToNotes(act, opts);
  return (globalThis as { SOLFEGE_NO_FILTER?: boolean }).SOLFEGE_NO_FILTER ? notes : ghostFilter(notes);
}

const NOTE_OPTS: Record<string, NoteOptions> = {
  mix: { onsetThresh: 0.5, frameThresh: 0.3, minNoteLen: 8 },
  other: { onsetThresh: 0.5, frameThresh: 0.3, minNoteLen: 8 },
  bass: { onsetThresh: 0.5, frameThresh: 0.3, minNoteLen: 8, minMidi: 23, maxMidi: 67 },
  vocals: { onsetThresh: 0.55, frameThresh: 0.35, minNoteLen: 11, minMidi: 40, maxMidi: 96 },
};

/** Écoute du morceau : séparation éventuelle, transcription des notes, suivi des temps. */
export async function analyzeAudio(
  input: AnalyzeInput,
  models: Models,
  mode: SeparationMode,
  onProgress: Progress = () => {},
): Promise<RawAnalysis> {
  let channels = input.channels;
  if (input.sampleRate !== DEMUCS_SR) channels = channels.map((c) => resample(c, input.sampleRate, DEMUCS_SR));
  const durationSeconds = channels[0].length / DEMUCS_SR;
  const mix22k = resample(toMono(channels), DEMUCS_SR, BP_SAMPLE_RATE);
  onProgress(0.02, 'Préparation du son');
  await yieldToUi();

  let separated = false;
  let stems: Stems | null = null;
  let stemEnergy: Record<string, number> | undefined;
  if (mode !== 'solo') {
    const demucs = await models.loadDemucs();
    let multi = mode === 'groupe';
    if (mode === 'auto') {
      onProgress(0.04, 'Reconnaissance des instruments');
      const probe = await separate(models.ort, demucs, loudestExcerpt(channels, 7.8), (f) => onProgress(0.04 + 0.06 * f, 'Reconnaissance des instruments'));
      const e = { drums: energy(probe.drums), bass: energy(probe.bass), other: energy(probe.other), vocals: energy(probe.vocals) };
      const tot = e.drums + e.bass + e.other + e.vocals || 1;
      stemEnergy = { drums: e.drums / tot, bass: e.bass / tot, other: e.other / tot, vocals: e.vocals / tot };
      multi = isMultiInstrument(stemEnergy);
    }
    if (multi) {
      stems = await separate(models.ort, demucs, channels, (f) => onProgress(0.1 + 0.6 * f, `Séparation des instruments ${Math.round(f * 100)} %`));
      separated = true;
      const e = { drums: energy(stems.drums), bass: energy(stems.bass), other: energy(stems.other), vocals: energy(stems.vocals) };
      const tot = e.drums + e.bass + e.other + e.vocals || 1;
      stemEnergy = { drums: e.drums / tot, bass: e.bass / tot, other: e.other / tot, vocals: e.vocals / tot };
    }
  }

  const tracks: RawTrack[] = [];
  const base = separated ? 0.7 : 0.1;
  const span = 0.95 - base;
  if (stems && stemEnergy) {
    const present = (['other', 'bass', 'vocals'] as const).filter((s) => stemEnergy![s] > 0.015);
    let i = 0;
    for (const s of present) {
      const audio = stemTo22k(stems[s]);
      const notes = await transcribe(models, audio, NOTE_OPTS[s], (f) => onProgress(base + (span * (i + f)) / (present.length + 1), 'Transcription des notes'));
      if (notes.length >= 4) tracks.push({ source: s, notes });
      i++;
      await yieldToUi();
    }
    if (stemEnergy.drums > 0.015) {
      const notes = transcribeDrums(stemTo22k(stems.drums));
      if (notes.length >= 4) tracks.push({ source: 'drums', notes });
    }
  } else {
    const notes = await transcribe(models, mix22k, NOTE_OPTS.mix, (f) => onProgress(base + span * f, 'Transcription des notes'));
    tracks.push({ source: 'mix', notes });
  }

  onProgress(0.96, 'Tempo et mesure');
  await yieldToUi();
  const pitched = tracks.filter((t) => t.source !== 'drums').flatMap((t) => t.notes);
  const drumNotes = tracks.find((t) => t.source === 'drums')?.notes ?? [];
  let env = onsetEnvelope(mix22k);
  env = addNoteOnsets(env, pitched, 1);
  if (drumNotes.length) env = addNoteOnsets(env, drumNotes, 1.5);
  const tempo = estimateTempo(env)[0].bpm;
  const beats = smoothBeats(trackBeats(env, tempo));
  onProgress(1, 'Analyse terminée');
  return { durationSeconds, separated, tracks, beats, stemEnergy };
}

export function isMultiInstrument(e: Record<string, number>): boolean {
  return e.drums > 0.06 || e.vocals > 0.25 || e.bass > 0.3 || e.other < 0.6;
}

/** Piano ou guitare ? Indices : étendue, notes très graves ou très aiguës, taille des accords. */
export function guessFamily(notes: RawNote[]): 'piano' | 'guitare' {
  if (!notes.length) return 'piano';
  let below = 0, above = 0, maxPoly = 0;
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  for (const n of notes) { if (n.pitch < 40) below++; if (n.pitch > 88) above++; }
  const active: RawNote[] = [];
  for (const n of sorted) {
    for (let i = active.length - 1; i >= 0; i--) if (active[i].end <= n.start + 0.03) active.splice(i, 1);
    active.push(n);
    if (active.length > maxPoly) maxPoly = active.length;
  }
  const outOfRange = (below + above) / notes.length;
  if (outOfRange > 0.02 || maxPoly > 6) return 'piano';
  return 'guitare';
}

interface Regrid { beats: number[]; subdivision: 2 | 3 }

/** Positions des attaques dans les temps, pour décider binaire / ternaire. */
function subdivisionOf(beats: number[], notes: RawNote[]): 2 | 3 {
  const t2b = makeTimeToBeat(beats);
  return detectSubdivision(notes.map((n) => t2b(n.start)), notes.map((n) => 0.3 + n.amplitude));
}

function medianInterval(beats: number[]): number {
  const d = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)] ?? 0.5;
}

/** Mise en partition à partir de l'écoute. Rapide : peut être relancée avec d'autres options. */
export function buildScore(raw: RawAnalysis, options: ScoreOptions): Score {
  const pitchedTracks = raw.tracks.filter((t) => t.source !== 'drums');
  const allPitched = pitchedTracks.flatMap((t) => t.notes);
  const allNotes = raw.tracks.flatMap((t) => t.notes);
  const key = detectKey(allPitched);

  let beats = raw.beats.length >= 4 ? raw.beats : [0, 0.5, 1, 1.5];
  const rhythmNotes = allPitched.length ? allPitched : allNotes;
  let grid: Regrid = { beats, subdivision: subdivisionOf(beats, rhythmNotes) };
  let meter = meterFor(grid, rhythmNotes, options.beatsPerMeasure);
  let bpm = 60 / medianInterval(grid.beats);
  // Battue trop rapide en 3 temps : c'est une mesure composée (6/8…) dont on a suivi les croches.
  if (grid.subdivision === 2 && meter.beatsPerMeasure === 3 && bpm > 150 && !options.beatsPerMeasure) {
    const nb: number[] = [];
    for (let i = meter.downbeat; i < grid.beats.length; i += 3) nb.push(grid.beats[i]);
    if (nb.length >= 4) {
      // on prolonge vers le début
      const per = nb[1] - nb[0];
      while (nb[0] - per > -per) { nb.unshift(nb[0] - per); if (nb[0] < 0) break; }
      grid = { beats: nb, subdivision: 3 };
      meter = meterFor(grid, rhythmNotes, undefined);
      bpm = 60 / medianInterval(nb);
    }
  }
  if (options.downbeatShift) meter = { ...meter, downbeat: (((meter.downbeat + options.downbeatShift) % meter.beatsPerMeasure) + meter.beatsPerMeasure) % meter.beatsPerMeasure };
  beats = grid.beats;
  const timeToBeat = makeTimeToBeat(beats);
  const upb = unitsPerBeat(meter);
  const gridStep = chooseGrid(rhythmNotes, timeToBeat, meter);

  // Début de la première mesure : premier « premier temps » avant ou sur la première note.
  const firstBeat = Math.min(...allNotes.map((n) => timeToBeat(n.start)));
  let origin = meter.downbeat;
  while (origin > firstBeat + 0.25) origin -= meter.beatsPerMeasure;
  while (origin + meter.beatsPerMeasure <= firstBeat + 0.25) origin += meter.beatsPerMeasure;
  const ctx = { timeToBeat, meter, originBeat: origin, grid: gridStep };

  const parts: PartScore[] = [];
  const soloFamily: 'piano' | 'guitare' = options.instrument === 'auto' ? guessFamily(allPitched) : options.instrument;
  let idx = 1;
  for (const t of raw.tracks) {
    const q = quantizeNotes(t.notes, ctx);
    if (!q.length) continue;
    const id = `P${idx++}`;
    if (t.source === 'drums') {
      parts.push({ id, name: FAMILY_LABEL.batterie, family: 'batterie', notes: q.map((n) => ({ ...n, dur: 1 })), staves: [], midiProgram: 0 });
    } else if (t.source === 'bass') {
      parts.push({ id, name: FAMILY_LABEL.basse, family: 'basse', notes: monophonic(q, 'loud'), staves: [], midiProgram: 33 });
    } else if (t.source === 'vocals') {
      parts.push({ id, name: FAMILY_LABEL.voix, family: 'voix', notes: monophonic(q, 'loud'), staves: [], midiProgram: 52 });
    } else {
      const fam: Family = soloFamily;
      parts.push({ id, name: FAMILY_LABEL[fam], family: fam, notes: q, staves: [], midiProgram: fam === 'guitare' ? 24 : 0 });
    }
  }

  const unitsPerMeasure = upb * meter.beatsPerMeasure;
  let firstStart = Math.min(...parts.flatMap((p) => p.notes.map((n) => n.start)));
  if (!isFinite(firstStart)) firstStart = 0;
  // Levée : si la musique commence dans la seconde moitié de la première mesure.
  let firstMeasureUnits = unitsPerMeasure;
  if (firstStart >= unitsPerMeasure / 2) {
    const cut = Math.floor(firstStart / upb) * upb;
    firstMeasureUnits = unitsPerMeasure - cut;
    for (const p of parts) for (const n of p.notes) n.start -= cut;
  }
  const end = Math.max(...parts.flatMap((p) => p.notes.map((n) => n.start + n.dur)), 1);
  const nMeasures = Math.max(1, 1 + Math.ceil(Math.max(0, end - firstMeasureUnits) / unitsPerMeasure));
  const totalUnits = firstMeasureUnits + (nMeasures - 1) * unitsPerMeasure;

  for (const p of parts) p.staves = stavesFor(p, totalUnits, upb);

  const layout: ScoreLayout = {
    unitsPerBeat: upb,
    beatsPerMeasure: meter.beatsPerMeasure,
    unitsPerMeasure,
    firstMeasureUnits,
    nMeasures,
    key,
    meter,
    bpm,
    title: options.title,
  };
  return { layout, parts };
}

function meterFor(grid: Regrid, notes: RawNote[], forced?: number): MeterInfo {
  const t2b = makeTimeToBeat(grid.beats);
  const per = medianInterval(grid.beats);
  return detectMeter(
    notes.map((n) => ({ beat: t2b(n.start), durBeats: (n.end - n.start) / per, pitch: n.pitch, amplitude: n.amplitude })),
    grid.beats.length + 8,
    grid.subdivision,
    { beatsPerMeasure: forced },
  );
}

function stavesFor(p: PartScore, totalUnits: number, upb: number): PartScore['staves'] {
  const ev = (n: QNote[]) => toStaffEvents(n, totalUnits, upb);
  switch (p.family) {
    case 'piano': {
      const { right, left } = splitHands(p.notes);
      return [{ clef: 'G', events: ev(right) }, { clef: 'F', events: ev(left) }];
    }
    case 'guitare': return [{ clef: 'G8vb', events: ev(p.notes) }];
    case 'basse': return [{ clef: 'F8vb', events: ev(p.notes) }];
    case 'batterie': return [{ clef: 'percussion', events: ev(p.notes) }];
    default: return [{ clef: 'G', events: ev(p.notes) }];
  }
}
