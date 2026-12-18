// Chaîne complète : audio → (séparation) → notes → tempo, mesure, tonalité → partition.

import { activationsToNotes, BP_SAMPLE_RATE, runBasicPitch } from './basicPitch';
import type { NoteOptions, RawNote } from './basicPitch';
import { resample, rms, toMono } from './dsp';
import { transcribeDrums } from './drums';
import { detectKey } from './key';
import type { OrtModule, OrtSession, Progress } from '../../socle/ia/ort';
import { accentAt, addNoteOnsets, detectMeter, detectSubdivision, estimateTempo, makeBeatToTime, makeTimeToBeat, onsetEnvelope, smoothBeats, trackBeats } from './rhythm';
import type { MeterInfo, MeterNote } from './rhythm';
import { chooseGrid, FAMILY_LABEL, monophonic, quantizeNotes, splitHands, toStaffEvents, toTablature, unitsPerBeat } from './score';
import type { Family, PartScore, QNote, Score, ScoreLayout } from './score';
import { DEMUCS_SR, separate } from '../../socle/ia/separation';
import type { Stems } from '../../socle/ia/separation';

export interface AnalyzeInput {
  /** Canaux audio (1 ou 2). */
  channels: Float32Array[];
  sampleRate: number;
}

export type SeparationMode = 'auto' | 'solo' | 'groupe';
export type InstrumentChoice = 'auto' | 'piano' | 'guitare' | 'voix';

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
  /** Ressemblance du rythme à lui-même décalé d'un demi-temps / d'un tiers de temps. */
  tatum?: { half: number; third: number; quarter: number };
  /** Instants (s) des attaques nettes des 30 premières secondes : sert à retrouver une pulsation comptée. */
  onsets?: number[];
}

export interface ScoreOptions {
  title: string;
  instrument: InstrumentChoice;
  /** Forcer la mesure (temps par mesure), sinon détection. */
  beatsPerMeasure?: number;
  /** Décalage manuel du premier temps, en temps (0 = détection). */
  downbeatShift?: number;
  /**
   * Pulsation comptée à voix haute avant de jouer (« 1, 2, 3, 4 », dans n'importe quelle langue, en montant
   * ou en descendant) : 'auto' la cherche, un nombre impose combien de temps ont été comptés. Absent = non.
   */
  countIn?: 'auto' | number;
  /** Guitare : ajouter une portée de tablature sous la portée (oui par défaut). */
  tablature?: boolean;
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

/** Réglages ajustables par les essais (tests/tune.ts). */
export const TUNE = { minAmp: 0.38, onsetThresh: 0.5, frameThresh: 0.3, minNoteLen: 8, smooth: 3 };

function ghostFilter(input: RawNote[]): RawNote[] {
  // Réglé sur le corpus de test (tests/debug-pairs.ts) :
  // 1) notes très faibles ou sans attaque détectée : presque toujours fausses ;
  let notes = input.filter((n) => n.amplitude >= TUNE.minAmp && (n.onset ?? 1) > 0.0001);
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
  // 2 bis) note isolée très loin du registre du morceau (plus d'une octave au-delà de 95 % des notes).
  if (notes.length >= 20) {
    const ps = notes.map((n) => n.pitch).sort((a, b) => a - b);
    const lo = ps[Math.floor(ps.length * 0.05)] - 15, hi = ps[Math.floor(ps.length * 0.95)] + 15;
    notes = notes.filter((n) => n.pitch >= lo && n.pitch <= hi);
  }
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
  // melodiaTrick désactivé : ces notes « sans attaque » sont presque toutes fausses (et le calcul est long).
  const notes = activationsToNotes(act, { melodiaTrick: false, ...opts, onsetThresh: opts.onsetThresh === 0.5 ? TUNE.onsetThresh : opts.onsetThresh, frameThresh: opts.frameThresh === 0.3 ? TUNE.frameThresh : opts.frameThresh, minNoteLen: opts.minNoteLen === 8 ? TUNE.minNoteLen : opts.minNoteLen });
  return (globalThis as { SOLFEGE_NO_FILTER?: boolean }).SOLFEGE_NO_FILTER ? notes : ghostFilter(notes);
}

const NOTE_OPTS: Record<string, NoteOptions> = {
  mix: { onsetThresh: 0.5, frameThresh: 0.3, minNoteLen: 8 },
  other: { onsetThresh: 0.5, frameThresh: 0.3, minNoteLen: 8 },
  bass: { onsetThresh: 0.5, frameThresh: 0.3, minNoteLen: 8, minMidi: 23, maxMidi: 60 },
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
      // La voix a une attaque douce : le modèle la repère avec environ 50 ms de retard.
      if (s === 'vocals') for (const n of notes) { n.start = Math.max(0, n.start - 0.045); n.end = Math.max(n.start + 0.05, n.end - 0.045); }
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
  const onsets = earlyOnsets(env);
  env = addNoteOnsets(env, pitched, 1);
  if (drumNotes.length) env = addNoteOnsets(env, drumNotes, 1.5);
  const tempo = estimateTempo(env)[0].bpm;
  const beats = trackBeats(env, tempo);
  const tatum = tatumEvidence(env, beats);
  onProgress(1, 'Analyse terminée');
  return { durationSeconds, separated, tracks, beats, stemEnergy, tatum, onsets };
}

function tatumEvidence(env: Float32Array, beats: number[]): { half: number; third: number; quarter: number } {
  if (beats.length < 4) return { half: 0, third: 0, quarter: 0 };
  const fps = 22050 / 256;
  const period = medianInterval(beats) * fps;
  const ac = (lag: number) => {
    const l0 = Math.floor(lag), f = lag - l0;
    let a = 0, b = 0, e = 0;
    for (let i = l0 + 1; i < env.length; i++) { a += env[i] * env[i - l0]; b += env[i] * env[i - l0 - 1]; e += env[i] * env[i]; }
    return e ? (a * (1 - f) + b * f) / e : 0;
  };
  return { half: ac(period / 2), third: (ac(period / 3) + ac((2 * period) / 3)) / 2, quarter: ac(period / 4) };
}

/** Attaques nettes du début du morceau (pics de l'enveloppe d'attaques). */
function earlyOnsets(env: Float32Array, seconds = 30): number[] {
  const fps = 22050 / 256;
  const n = Math.min(env.length, Math.round(seconds * fps));
  const out: number[] = [];
  let last = -100;
  for (let i = 2; i < n - 2; i++) {
    if (env[i] > 1.2 && env[i] >= env[i - 1] && env[i] > env[i + 1] && env[i] >= env[i - 2] && env[i] >= env[i + 2] && i - last > 0.16 * fps) {
      out.push(i / fps);
      last = i;
    }
  }
  return out;
}

export interface CountIn {
  /** Nombre de temps comptés. */
  count: number;
  /** Durée d'un temps (s). */
  period: number;
  /** Instant où la musique commence (premier temps après le compte). */
  musicStart: number;
}

/**
 * Retrouve une pulsation comptée au tout début : une suite d'attaques régulières (les nombres dits à voix
 * haute, peu importe la langue ou le sens), avant les premières vraies notes.
 */
export function detectCountIn(onsets: number[], notes: RawNote[], want: 'auto' | number): CountIn | null {
  if (onsets.length < 2) return null;
  const o0 = onsets[0];
  // Début probable de la musique : la première vraie note tenue (un mot dit n'en produit en général pas).
  const firstNote = notes.filter((n) => n.amplitude >= 0.45 && n.end - n.start >= 0.3).map((n) => n.start).sort((x, y) => x - y)[0] ?? Infinity;
  let best: { run: number[]; d: number; score: number } | null = null;
  for (let j = 1; j < Math.min(onsets.length, 10); j++) {
    const d = onsets[j] - o0;
    if (d < 0.28 || d > 1.6) continue;
    const tol = Math.max(0.05, 0.14 * d);
    const limit = typeof want === 'number' ? Infinity : firstNote - 0.15 * d;
    const run = [o0];
    for (;;) {
      const expected = run[run.length - 1] + d;
      if (expected > limit || run.length >= (typeof want === 'number' ? want : 16)) break;
      const hit = onsets.find((t) => Math.abs(t - expected) <= tol);
      if (hit === undefined) break;
      run.push(hit);
    }
    if (run.length < 2) continue;
    // Un mot de plusieurs syllabes donne plusieurs attaques : on garde la battue qui explique le plus de
    // temps avant la musique, et qui s'enchaîne le mieux avec elle (musique ≈ un temps après le dernier compte).
    const period = (run[run.length - 1] - run[0]) / (run.length - 1);
    const gap = isFinite(firstNote) ? (firstNote - run[run.length - 1]) / period : 1;
    if (typeof want !== 'number' && gap < 0.6) continue;
    const score = run.length - 0.5 * Math.min(1, Math.abs(gap - 1));
    if (!best || score > best.score) best = { run, d: period, score };
  }
  if (!best) return null;
  let count = typeof want === 'number' ? want : best.run.length;
  if (typeof want !== 'number' && count > 8) count = 4;
  if (count < 2) return null;
  const period = best.d;
  let musicStart = o0 + count * period;
  // Les mots dits ne tombent pas au centième près : on cale le début de la musique sur la vraie première
  // note proche du temps attendu. Si la personne a marqué une pause après le compte, sur la première note.
  const starts = notes.filter((n) => n.amplitude >= 0.4 && n.start >= musicStart - 0.35 * period).map((n) => n.start).sort((x, y) => x - y);
  if (starts.length) musicStart = starts[0];
  else {
    const near = onsets.find((t) => Math.abs(t - musicStart) <= 0.3 * period);
    if (near !== undefined) musicStart = near;
  }
  return { count, period, musicStart };
}

export function isMultiInstrument(e: Record<string, number>): boolean {
  return e.drums > 0.06 || e.vocals > 0.25 || e.bass > 0.3 || e.other < 0.6;
}

/** Piano ou guitare ? Indices : étendue, notes très graves ou très aiguës, taille des accords. */
export function guessFamily(notes: RawNote[]): 'piano' | 'guitare' {
  if (!notes.length) return 'piano';
  let below = 0, above = 0, maxPoly = 0;
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  for (const n of notes) { if (n.pitch < 40) below++; if (n.pitch > 84) above++; }
  const active: RawNote[] = [];
  for (const n of sorted) {
    for (let i = active.length - 1; i >= 0; i--) if (active[i].end <= n.start + 0.03) active.splice(i, 1);
    active.push(n);
    if (active.length > maxPoly) maxPoly = active.length;
  }
  const outOfRange = (below + above) / notes.length;
  if (outOfRange > 0.02 || below + above >= 2 || maxPoly > 8) return 'piano';
  // Registre : la guitare sonne grave (centre vers sol 3), le piano se joue plus haut.
  const ps = notes.map((n) => n.pitch).sort((a, b) => a - b);
  return ps[Math.floor(ps.length / 2)] < 63 ? 'guitare' : 'piano';
}

interface Regrid { beats: number[]; subdivision: 2 | 3 }

/** Positions des attaques dans les temps, pour décider binaire / ternaire. */
function subdivisionOf(beats: number[], notes: RawNote[], tatum?: RawAnalysis['tatum']): 2 | 3 {
  // Le son d'abord : le rythme se ressemble-t-il à un demi-temps ou à un tiers de temps d'écart ?
  if (tatum && Math.max(tatum.half, tatum.third, tatum.quarter) > 0.05) {
    // ternaire seulement si l'indice est net (un morceau tout en noires ne dit rien de la subdivision)
    return tatum.third >= 0.1 && tatum.third > 1.15 * Math.max(tatum.half, tatum.quarter) ? 3 : 2;
  }
  const t2b = makeTimeToBeat(beats);
  if ((globalThis as { SOLFEGE_DEBUG?: boolean }).SOLFEGE_DEBUG) {
    const h = new Array(12).fill(0);
    for (const n of notes) { const f = t2b(n.start); h[Math.round((f - Math.floor(f)) * 12) % 12] += 1; }
    console.log('   positions dans le temps (12e)', h.join(' '));
  }
  return detectSubdivision(notes.map((n) => t2b(n.start)), notes.map((n) => 0.3 + n.amplitude));
}

function medianInterval(beats: number[]): number {
  const d = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)] ?? 0.5;
}

/** Mise en partition à partir de l'écoute. Rapide : peut être relancée avec d'autres options. */
export function buildScore(raw: RawAnalysis, options: ScoreOptions): Score {
  // Pulsation comptée à voix haute : elle donne le tempo et le premier temps, et ne s'écrit pas.
  const countIn = options.countIn !== undefined && raw.onsets
    ? detectCountIn(raw.onsets, raw.tracks.filter((t) => t.source !== 'drums').flatMap((t) => t.notes), options.countIn)
    : null;
  if (countIn) {
    const from = countIn.musicStart - 0.3 * countIn.period;
    raw = { ...raw, tracks: raw.tracks.map((t) => ({ ...t, notes: t.notes.filter((n) => n.start >= from) })) };
  }
  const pitchedTracks = raw.tracks.filter((t) => t.source !== 'drums');
  const allPitched = pitchedTracks.flatMap((t) => t.notes);
  const allNotes = raw.tracks.flatMap((t) => t.notes);
  if (!allNotes.length) throw new Error('Aucune note n’a été reconnue dans ce morceau.');
  const key = detectKey(allPitched);

  // Les temps suivis ont une gigue d'une trame (11,6 ms) : on les lisse, sans gommer les rubatos.
  let beats = raw.beats.length >= 4 ? smoothBeats(raw.beats, TUNE.smooth) : [0, 0.5, 1, 1.5];
  const rhythmNotes = allPitched.length ? allPitched : allNotes;
  let countDownbeat = -1;
  if (countIn) {
    // La grille des temps part du compte : même battue, calée pour qu'un temps tombe au début de la musique.
    const tracked = medianInterval(beats);
    if (Math.abs(tracked - countIn.period) / countIn.period < 0.12) {
      const near = beats.reduce((b, t) => (Math.abs(t - countIn.musicStart) < Math.abs(b - countIn.musicStart) ? t : b), beats[0]);
      const delta = countIn.musicStart - near;
      beats = beats.map((t) => t + delta);
    } else {
      beats = [];
      for (let t = countIn.musicStart - countIn.count * countIn.period; t < raw.durationSeconds + 2 * countIn.period; t += countIn.period) beats.push(t);
    }
    countDownbeat = beats.reduce((bi, t, i) => (Math.abs(t - countIn.musicStart) < Math.abs(beats[bi] - countIn.musicStart) ? i : bi), 0);
  }
  // La battue suivie peut être décalée d'un demi-temps (contretemps) : on la recale sur les
  // notes accentuées (basses, notes longues).
  if (!countIn) {
    const mn = meterNotes(beats, rhythmNotes);
    if ((globalThis as { SOLFEGE_DEBUG?: boolean }).SOLFEGE_DEBUG) console.log('   accent temps', accentAt(mn, 0, 1).toFixed(1), 'contretemps', accentAt(mn, 0.5, 1).toFixed(1), 'graves seuls', bassAt(mn, 0).toFixed(1), bassAt(mn, 0.5).toFixed(1));
    const on = accentAt(mn, 0, 1), off = accentAt(mn, 0.5, 1);
    if (off > 1.5 * on || (bassAt(mn, 0.5) > 2 * bassAt(mn, 0) && off > 0.8 * on)) {
      const b2t = makeBeatToTime(beats);
      beats = beats.map((_, i) => b2t(i - 0.5)).concat(b2t(beats.length - 0.5));
    }
  }
  let grid: Regrid = { beats, subdivision: subdivisionOf(beats, rhythmNotes, raw.tatum) };
  // En ternaire, la battue peut être décalée d'une croche (un tiers de temps) : même recalage sur les basses.
  if (grid.subdivision === 3 && !countIn) {
    const mn = meterNotes(beats, rhythmNotes);
    const score = (ph: number) => accentAt(mn, ph, 1) + 3 * bassAt(mn, ph);
    const s0 = score(0), s1 = score(1 / 3), s2 = score(2 / 3);
    const best = s1 > s2 ? 1 / 3 : 2 / 3;
    if (Math.max(s1, s2) > 1.5 * s0) {
      const b2t = makeBeatToTime(beats);
      beats = beats.map((_, i) => b2t(i - 1 + best)).concat(b2t(beats.length - 1 + best));
      grid = { beats, subdivision: 3 };
    }
  }
  // Le nombre de temps comptés donne en général la mesure (3 → 3 temps, 4 ou 8 → 4 temps, 6 → 3 temps).
  const countMeter = countIn ? ({ 3: 3, 4: 4, 6: 3, 8: 4 } as Record<number, number>)[countIn.count] : undefined;
  let meter = meterFor(grid, rhythmNotes, options.beatsPerMeasure ?? countMeter);
  if (countIn) meter = { ...meter, downbeat: countDownbeat % meter.beatsPerMeasure };
  let bpm = 60 / medianInterval(grid.beats);
  if (grid.subdivision === 2 && meter.beatsPerMeasure === 3 && !options.beatsPerMeasure && !countIn) {
    const mn = meterNotes(grid.beats, rhythmNotes);
    const d = meter.downbeat;
    const b2t = makeBeatToTime(grid.beats);
    let nb: number[] | null = null;
    if (bpm > 150) {
      // Battue rapide à 3 temps : mesure composée dont on a suivi les croches (1 temps = 3 croches).
      nb = [];
      for (let i = d - 3 * Math.ceil(d / 3); i < grid.beats.length + 3; i += 3) nb.push(b2t(i));
    } else if (accentAt(mn, d + 1.5, 3) > 1.2 * Math.max(accentAt(mn, d + 1, 3), accentAt(mn, d + 2, 3))) {
      // 6 croches par mesure accentuées 1 et 4 : c'est du 6/8 (deux temps de noire pointée), pas du 3/4.
      nb = [];
      for (let x = d - 3 * Math.ceil(d / 3); x < grid.beats.length + 1.5; x += 1.5) nb.push(b2t(x));
    }
    if (nb && nb.length >= 4) {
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
  const soloFamily: 'piano' | 'guitare' | 'voix' = options.instrument === 'auto' ? guessFamily(allPitched) : options.instrument;
  let idx = 1;
  for (const t of raw.tracks) {
    const q = quantizeNotes(t.notes, ctx);
    if (!q.length) continue;
    const id = `P${idx++}`;
    if (t.source === 'drums') {
      // Sans grosse caisse, ce sont des claquements de mains (ou une percussion seule) : une seule ligne.
      const graves = q.filter((n) => n.pitch === 36).length;
      if (graves < 0.1 * q.length) {
        const vus = new Set<number>();
        const mains = q.filter((n) => !vus.has(n.start) && vus.add(n.start)).map((n) => ({ ...n, pitch: 38, dur: 1 }));
        parts.push({ id, name: 'Mains', family: 'batterie', notes: mains, staves: [], midiProgram: 0 });
        continue;
      }
      parts.push({ id, name: FAMILY_LABEL.batterie, family: 'batterie', notes: q.map((n) => ({ ...n, dur: 1 })), staves: [], midiProgram: 0 });
    } else if (t.source === 'bass') {
      parts.push({ id, name: FAMILY_LABEL.basse, family: 'basse', notes: monophonic(q, 'loud'), staves: [], midiProgram: 33 });
    } else if (t.source === 'vocals') {
      parts.push({ id, name: FAMILY_LABEL.voix, family: 'voix', notes: monophonic(q, 'loud'), staves: [], midiProgram: 52 });
    } else {
      // « Voix » choisie : la ligne chantée seule. Si la voix a déjà sa propre piste (séparation),
      // le reste est un accompagnement, piano ou guitare.
      const dejaVoix = raw.tracks.some((x) => x.source === 'vocals');
      const fam: Family = soloFamily === 'voix' && dejaVoix ? guessFamily(t.notes) : soloFamily;
      if (fam === 'voix') {
        parts.push({ id, name: FAMILY_LABEL.voix, family: 'voix', notes: monophonic(q, 'loud'), staves: [], midiProgram: 52 });
        continue;
      }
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

  for (const p of parts) p.staves = stavesFor(p, totalUnits, upb, unitsPerMeasure, firstMeasureUnits, options.tablature !== false);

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
  return { layout, parts, countIn: countIn ?? undefined };
}

function bassAt(mn: MeterNote[], phase: number): number {
  const ps = mn.map((n) => n.pitch).sort((a, b) => a - b);
  const cut = ps[Math.floor(ps.length * 0.1)] ?? 0;
  return accentAt(mn.filter((n) => n.pitch <= cut), phase, 1, 0.1);
}

function meterNotes(beats: number[], notes: RawNote[]): MeterNote[] {
  const t2b = makeTimeToBeat(beats);
  const per = medianInterval(beats);
  return notes.map((n) => ({ beat: t2b(n.start), durBeats: (n.end - n.start) / per, pitch: n.pitch, amplitude: n.amplitude }));
}

function meterFor(grid: Regrid, notes: RawNote[], forced?: number): MeterInfo {
  return detectMeter(
    meterNotes(grid.beats, notes),
    grid.beats.length + 8,
    grid.subdivision,
    { beatsPerMeasure: forced },
  );
}

function stavesFor(p: PartScore, totalUnits: number, upb: number, measureUnits: number, firstMeasureUnits: number, tablature: boolean): PartScore['staves'] {
  const ev = (n: QNote[]) => toStaffEvents(n, totalUnits, upb, { measureUnits, firstMeasureUnits, percussive: p.family === 'batterie' });
  switch (p.family) {
    case 'piano': {
      const { right, left } = splitHands(p.notes);
      return [{ clef: 'G', events: ev(right) }, { clef: 'F', events: ev(left) }];
    }
    case 'guitare': {
      const events = ev(p.notes);
      return tablature ? [{ clef: 'G8vb', events }, { clef: 'TAB', events: toTablature(events) }] : [{ clef: 'G8vb', events }];
    }
    case 'basse': return [{ clef: 'F8vb', events: ev(p.notes) }];
    case 'batterie': return [{ clef: 'percussion', events: ev(p.notes) }];
    default: return [{ clef: 'G', events: ev(p.notes) }];
  }
}
