// Modèle de partition et mise en mesures : des notes en secondes vers des figures de notes.

import type { RawNote } from './basicPitch';
import type { KeyInfo } from './key';
import type { MeterInfo } from './rhythm';

export type Family = 'piano' | 'guitare' | 'basse' | 'voix' | 'batterie' | 'autre';

export const FAMILY_LABEL: Record<Family, string> = {
  piano: 'Piano',
  guitare: 'Guitare',
  basse: 'Basse',
  voix: 'Voix',
  batterie: 'Batterie',
  autre: 'Instrument',
};

/** Note quantifiée ; unité = double croche depuis le début de la première mesure. */
export interface QNote { pitch: number; start: number; dur: number; amplitude: number }

/** Événement d'une portée : accord (ou note seule) ou silence (pitches vide). */
export interface StaffEvent { start: number; dur: number; pitches: number[] }

export interface StaffScore {
  clef: 'G' | 'F' | 'G8vb' | 'F8vb' | 'percussion';
  events: StaffEvent[];
}

export interface PartScore {
  id: string;
  name: string;
  family: Family;
  staves: StaffScore[];
  /** Notes quantifiées (hauteurs réelles), pour le MIDI. */
  notes: QNote[];
  midiProgram: number;
}

export interface ScoreLayout {
  unitsPerBeat: 4 | 6;
  beatsPerMeasure: number;
  unitsPerMeasure: number;
  /** Longueur de la première mesure si levée (anacrouse), sinon = unitsPerMeasure. */
  firstMeasureUnits: number;
  nMeasures: number;
  key: KeyInfo;
  meter: MeterInfo;
  /** Tempo du temps écrit (noire ou noire pointée). */
  bpm: number;
  title: string;
}

export interface Score { layout: ScoreLayout; parts: PartScore[] }

export interface QuantizeContext {
  /** secondes → position en temps (grille des temps) */
  timeToBeat: (t: number) => number;
  meter: MeterInfo;
  /** Temps (index de grille) du début de la première mesure. */
  originBeat: number;
  /** Pas de la grille en doubles croches (1 = double croche, 2 = croche). */
  grid: number;
}

export function unitsPerBeat(meter: MeterInfo): 4 | 6 { return meter.subdivision === 3 ? 6 : 4; }

export function quantizeNotes(notes: RawNote[], ctx: QuantizeContext): QNote[] {
  const upb = unitsPerBeat(ctx.meter);
  const g = ctx.grid;
  const out: QNote[] = [];
  const seen = new Map<string, QNote>();
  for (const n of notes) {
    const us = (ctx.timeToBeat(n.start) - ctx.originBeat) * upb;
    const ue = (ctx.timeToBeat(n.end) - ctx.originBeat) * upb;
    const start = Math.max(0, Math.round(us / g) * g);
    const end = Math.max(start + g, Math.round(ue / g) * g);
    const key = `${n.pitch}:${start}`;
    const prev = seen.get(key);
    if (prev) {
      prev.dur = Math.max(prev.dur, end - start);
      prev.amplitude = Math.max(prev.amplitude, n.amplitude);
      continue;
    }
    const q = { pitch: n.pitch, start, dur: end - start, amplitude: n.amplitude };
    seen.set(key, q);
    out.push(q);
  }
  out.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  // Une même hauteur ne peut pas se chevaucher : on coupe la précédente.
  const lastByPitch = new Map<number, QNote>();
  for (const q of out) {
    const p = lastByPitch.get(q.pitch);
    if (p && p.start + p.dur > q.start) p.dur = q.start - p.start;
    lastByPitch.set(q.pitch, q);
  }
  return out.filter((q) => q.dur > 0);
}

/** Choix du pas de grille : croche si presque aucune attaque ne tombe sur les doubles croches. */
export function chooseGrid(notes: RawNote[], timeToBeat: (t: number) => number, meter: MeterInfo): number {
  const upb = unitsPerBeat(meter);
  let odd = 0, total = 0;
  for (const n of notes) {
    const u = timeToBeat(n.start) * upb;
    const r = Math.round(u);
    total++;
    if (((r % 2) + 2) % 2 === 1) odd++;
  }
  if (!total) return 2;
  return odd / total < 0.1 ? 2 : 1;
}

/** Répartition main droite / main gauche pour le piano. */
export function splitHands(notes: QNote[]): { right: QNote[]; left: QNote[] } {
  const right: QNote[] = [], left: QNote[] = [];
  let meanR = 69, meanL = 47;
  const groups = groupByStart(notes);
  for (const g of groups) {
    const split = Math.min(66, Math.max(53, (meanR + meanL) / 2));
    let r = g.filter((n) => n.pitch >= split), l = g.filter((n) => n.pitch < split);
    r.sort((a, b) => a.pitch - b.pitch); l.sort((a, b) => a.pitch - b.pitch);
    while (r.length > 1 && r[r.length - 1].pitch - r[0].pitch > 14) l.push(r.shift()!);
    l.sort((a, b) => a.pitch - b.pitch);
    while (l.length > 1 && l[l.length - 1].pitch - l[0].pitch > 14) r.unshift(l.pop()!);
    for (const n of r) { right.push(n); meanR += 0.15 * (n.pitch - meanR); }
    for (const n of l) { left.push(n); meanL += 0.15 * (n.pitch - meanL); }
    if (meanR - meanL < 10) { meanR += 1; meanL -= 1; }
  }
  return { right, left };
}

function groupByStart(notes: QNote[]): QNote[][] {
  const groups: QNote[][] = [];
  let cur: QNote[] = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch)) {
    if (cur.length && cur[0].start !== n.start) { groups.push(cur); cur = []; }
    cur.push(n);
  }
  if (cur.length) groups.push(cur);
  return groups;
}

/** Ligne mélodique : une seule note à la fois (la plus forte, ou la plus grave pour la basse). */
export function monophonic(notes: QNote[], prefer: 'loud' | 'low' | 'high' = 'loud'): QNote[] {
  const out: QNote[] = [];
  for (const g of groupByStart(notes)) {
    let best = g[0];
    for (const n of g) {
      if (prefer === 'loud' ? n.amplitude > best.amplitude : prefer === 'low' ? n.pitch < best.pitch : n.pitch > best.pitch) best = n;
    }
    out.push({ ...best });
  }
  for (let i = 0; i < out.length - 1; i++) {
    if (out[i].start + out[i].dur > out[i + 1].start) out[i].dur = out[i + 1].start - out[i].start;
  }
  return out.filter((n) => n.dur > 0);
}

/**
 * Notes d'une portée → suite d'accords et de silences sans chevauchement.
 * Une note tenue est coupée à l'attaque suivante de la portée ; les petits trous sont comblés
 * (jeu lié) pour éviter une partition hachée de silences.
 */
export function toStaffEvents(notes: QNote[], totalUnits: number, upb: number): StaffEvent[] {
  const groups = groupByStart(notes);
  const events: StaffEvent[] = [];
  let cursor = 0;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const start = g[0].start;
    if (start >= totalUnits) break;
    const next = i + 1 < groups.length ? Math.min(groups[i + 1][0].start, totalUnits) : totalUnits;
    const gap = next - start;
    let dur = Math.min(gap, Math.max(...g.map((n) => n.dur)));
    const rest = gap - dur;
    if (rest > 0 && (rest <= 2 || dur >= 0.6 * gap) && gap <= 4 * upb) dur = gap;
    // sinon, on arrondit la fin au temps si le silence restant est très court
    if (start > cursor) events.push({ start: cursor, dur: start - cursor, pitches: [] });
    const pitches = [...new Set(g.map((n) => n.pitch))].sort((a, b) => a - b);
    events.push({ start, dur, pitches });
    cursor = start + dur;
  }
  if (cursor < totalUnits) events.push({ start: cursor, dur: totalUnits - cursor, pitches: [] });
  return events;
}

/** Valeurs de notes possibles, en doubles croches. */
export const DURATION_TYPES: Record<number, { type: string; dots: number }> = {
  1: { type: '16th', dots: 0 },
  2: { type: 'eighth', dots: 0 },
  3: { type: 'eighth', dots: 1 },
  4: { type: 'quarter', dots: 0 },
  6: { type: 'quarter', dots: 1 },
  8: { type: 'half', dots: 0 },
  12: { type: 'half', dots: 1 },
  16: { type: 'whole', dots: 0 },
  24: { type: 'whole', dots: 1 },
};

/**
 * Découpe une durée placée à `pos` dans la mesure en figures écrites (liées entre elles),
 * en respectant les temps : on voit toujours où tombent les temps de la mesure.
 */
export function splitDuration(pos: number, len: number, upb: number, measureUnits: number, isRest: boolean): number[] {
  const out: number[] = [];
  let guard = 0;
  while (len > 0 && guard++ < 64) {
    const bp = pos % upb;
    let take: number;
    if (upb === 4) {
      if (bp !== 0) {
        const toBeat = 4 - bp;
        const halfOk = measureUnits !== 16 || Math.floor(pos / 8) === Math.floor((pos + 3) / 8);
        if (!isRest && bp === 2 && len === 4 && pos + 4 <= measureUnits && halfOk) take = 4; // syncope croche-noire-croche
        else if (len <= toBeat) take = isRest && len === 3 ? (bp % 2 === 1 ? 1 : 2) : len;
        else take = isRest && toBeat === 3 ? 1 : toBeat;
      } else {
        const room = measureUnits - pos;
        if (len < 4) take = isRest && len === 3 ? 2 : len;
        else {
          const cands = isRest ? [16, 8, 4] : [16, 12, 8, 6, 4];
          take = 4;
          for (const c of cands) {
            if (c > len || c > room) continue;
            if (measureUnits === 16 && c > 4) {
              const crosses = pos < 8 && pos + c > 8;
              const ok = !crosses || pos === 0 || (!isRest && pos === 4 && (c === 8 || c === 12));
              if (!ok) continue;
            }
            if (c === 6 && len !== 6) continue; // noire pointée seulement si la durée est exacte
            if (c === 12 && len < 12) continue;
            take = c;
            break;
          }
        }
      }
    } else {
      // mesure composée : temps = noire pointée (6 doubles croches)
      if (bp !== 0) {
        const seg = Math.min(len, 6 - bp);
        if (bp % 2 === 1) take = 1;
        else if (bp === 2 && seg >= 4 && !isRest) take = 4;
        else if (seg >= 2) take = 2;
        else take = 1;
      } else {
        const room = measureUnits - pos;
        if (len >= 6) {
          take = 6;
          for (const c of [24, 12]) {
            if (c <= len && c <= room && pos % 12 === 0 && (c !== 24 || measureUnits === 24)) { take = c; break; }
          }
        } else if (len === 5) take = 4;
        else if (len === 3 && isRest) take = 2;
        else take = len;
      }
    }
    out.push(take);
    pos += take;
    len -= take;
  }
  return out;
}

export interface WrittenNote { dur: number; pitches: number[]; tieStart: boolean; tieStop: boolean; wholeMeasureRest?: boolean }

/** Découpe les événements d'une portée en mesures et en figures écrites. */
export function layoutStaff(events: StaffEvent[], layout: ScoreLayout): WrittenNote[][] {
  const measures: WrittenNote[][] = [];
  const bounds: { start: number; len: number }[] = [];
  let p = 0;
  for (let m = 0; m < layout.nMeasures; m++) {
    const len = m === 0 ? layout.firstMeasureUnits : layout.unitsPerMeasure;
    bounds.push({ start: p, len });
    p += len;
    measures.push([]);
  }
  for (const ev of events) {
    let pos = ev.start, left = ev.dur;
    let first = true;
    while (left > 0) {
      const m = bounds.findIndex((b) => pos >= b.start && pos < b.start + b.len);
      if (m < 0) break;
      const b = bounds[m];
      const inMeasure = Math.min(left, b.start + b.len - pos);
      const isRest = ev.pitches.length === 0;
      // Dans une levée, les positions sont comptées depuis la fin de la mesure.
      const offset = b.len < layout.unitsPerMeasure ? layout.unitsPerMeasure - b.len : 0;
      const rel = pos - b.start + offset;
      if (isRest && inMeasure === b.len) {
        measures[m].push({ dur: b.len, pitches: [], tieStart: false, tieStop: false, wholeMeasureRest: true });
      } else {
        const pieces = splitDuration(rel, inMeasure, layout.unitsPerBeat, layout.unitsPerMeasure, isRest);
        pieces.forEach((d, i) => {
          const lastPiece = i === pieces.length - 1 && inMeasure === left;
          measures[m].push({
            dur: d,
            pitches: ev.pitches,
            tieStart: !isRest && !lastPiece,
            tieStop: !isRest && !(first && i === 0),
          });
        });
      }
      first = false;
      pos += inMeasure;
      left -= inMeasure;
    }
  }
  return measures;
}
