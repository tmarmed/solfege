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
export interface TabPosition { string: number; fret: number }
export interface StaffEvent { start: number; dur: number; pitches: number[]; tab?: TabPosition[] }

export interface StaffScore {
  clef: 'G' | 'F' | 'G8vb' | 'F8vb' | 'percussion' | 'TAB';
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

export interface Score {
  layout: ScoreLayout;
  parts: PartScore[];
  /** Pulsation comptée à voix haute retrouvée au début (non écrite dans la partition). */
  countIn?: { count: number; period: number; musicStart: number };
}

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

/**
 * Répartition main droite / main gauche pour le piano.
 * Autour de chaque instant, on cherche la hauteur qui sépare le mieux les notes en deux groupes
 * (seuil d'Otsu sur une fenêtre de deux mesures), puis on lisse ce seuil dans le temps.
 */
export function splitHands(notes: QNote[], windowUnits = 32): { right: QNote[]; left: QNote[] } {
  const right: QNote[] = [], left: QNote[] = [];
  const groups = groupByStart(notes);
  if (!groups.length) return { right, left };
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const thresholds: number[] = [];
  let lo = 0, hi = 0;
  for (const g of groups) {
    const t = g[0].start;
    while (lo < sorted.length && sorted[lo].start < t - windowUnits) lo++;
    while (hi < sorted.length && sorted[hi].start <= t + windowUnits) hi++;
    const hist = new Float32Array(128);
    let total = 0, sum = 0;
    for (let i = lo; i < hi; i++) { hist[sorted[i].pitch]++; total++; sum += sorted[i].pitch; }
    // Otsu : seuil qui maximise l'écart entre les deux groupes, cherché autour du do central.
    let best = -1, bestThr = 60, w0 = 0, s0 = 0;
    for (let p = 0; p < 127; p++) {
      w0 += hist[p]; s0 += hist[p] * p;
      const thr = p + 1; // notes < thr à gauche
      if (thr < 50 || thr > 72 || w0 === 0 || w0 === total) continue;
      const m0 = s0 / w0, m1 = (sum - s0) / (total - w0);
      // on préfère couper dans un « trou » : pénalité si des notes sont collées au seuil
      const near = hist[thr - 1] + hist[thr] + 0.5 * (hist[thr - 2] + hist[thr + 1]);
      const v = (w0 / total) * (1 - w0 / total) * (m1 - m0) * (m1 - m0) - 4 * (near / total) * (m1 - m0);
      const prior = -0.02 * Math.abs(thr - 60) * Math.abs(thr - 60);
      if (v + prior > best) { best = v + prior; bestThr = thr; }
    }
    // Un seul groupe serré (mélodie seule) : tout va dans la main correspondant au registre.
    const mean = total ? sum / total : 60;
    let minP = 127, maxP = 0;
    for (let i = lo; i < hi; i++) { if (sorted[i].pitch < minP) minP = sorted[i].pitch; if (sorted[i].pitch > maxP) maxP = sorted[i].pitch; }
    if (maxP - minP <= 12) bestThr = mean >= 57 ? minP : maxP + 1;
    thresholds.push(bestThr);
  }
  // lissage médian sur 5 groupes
  const smooth = thresholds.map((_, i) => {
    const w = thresholds.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  });
  groups.forEach((g, i) => {
    const thr = smooth[i];
    const r = g.filter((n) => n.pitch >= thr).sort((a, b) => a.pitch - b.pitch);
    const l = g.filter((n) => n.pitch < thr).sort((a, b) => a.pitch - b.pitch);
    // une main ne couvre guère plus d'une dixième
    while (r.length > 1 && r[r.length - 1].pitch - r[0].pitch > 16) l.push(r.shift()!);
    l.sort((a, b) => a.pitch - b.pitch);
    while (l.length > 1 && l[l.length - 1].pitch - l[0].pitch > 16) r.unshift(l.pop()!);
    right.push(...r); left.push(...l);
  });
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
export function toStaffEvents(
  notes: QNote[],
  totalUnits: number,
  upb: number,
  opts: { measureUnits?: number; firstMeasureUnits?: number; percussive?: boolean } = {},
): StaffEvent[] {
  const mu = opts.measureUnits ?? 0, fm = opts.firstMeasureUnits ?? mu;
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
    // Percussions : la durée n'a pas de sens, on écrit jusqu'à la frappe suivante (un temps au plus).
    if (opts.percussive) dur = Math.min(gap, upb - (start % upb));
    // Une note longue qui dépasse un temps d'une croche au plus s'arrête sur le temps.
    if (!opts.percussive && dur > upb && dur < gap) {
      const over = (start + dur) % upb;
      if (over > 0 && over <= 2) dur -= over;
    }
    // Une note qui déborde à peine sur la mesure suivante (une croche au plus) s'arrête à la barre.
    if (mu > 0 && !opts.percussive) {
      const end = start + dur;
      const over = end <= fm ? 0 : (end - fm) % mu;
      if (over > 0 && over <= 2 && dur > over && dur - over >= 2) dur -= over;
    }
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

export interface WrittenNote { dur: number; pitches: number[]; tab?: TabPosition[]; tieStart: boolean; tieStop: boolean; wholeMeasureRest?: boolean }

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
            tab: ev.tab,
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

/** Cordes à vide de la guitare (accord standard), de la 1re (mi aigu) à la 6e (mi grave). */
export const GUITAR_STRINGS = [64, 59, 55, 50, 45, 40];
const MAX_FRET = 19;

/**
 * Tablature : choisit pour chaque note une corde et une case. On cherche, accord par accord,
 * le doigté le plus compact et le plus proche de la position de main précédente.
 */
export function toTablature(events: StaffEvent[]): StaffEvent[] {
  let hand = 2; // case moyenne de la main
  const out: StaffEvent[] = [];
  for (const ev of events) {
    if (!ev.pitches.length) { out.push({ ...ev }); continue; }
    // hauteurs ramenées dans l'étendue de la guitare, six notes au plus
    let pitches = ev.pitches.map((p) => { while (p < 40) p += 12; while (p > 64 + MAX_FRET) p -= 12; return p; });
    pitches = [...new Set(pitches)].sort((a, b) => b - a).slice(0, 6);
    let best: TabPosition[] | null = null, bestCost = Infinity;
    const cur: TabPosition[] = [];
    const used = new Set<number>();
    const search = (i: number) => {
      if (i === pitches.length) {
        const frets = cur.filter((c) => c.fret > 0).map((c) => c.fret);
        const span = frets.length ? Math.max(...frets) - Math.min(...frets) : 0;
        const mean = frets.length ? frets.reduce((a, b) => a + b, 0) / frets.length : hand;
        const cost = (span > 4 ? 100 + span * 10 : span * 2) + Math.abs(mean - hand) * 1.5 + mean * 0.4;
        if (cost < bestCost) { bestCost = cost; best = cur.map((c) => ({ ...c })); }
        return;
      }
      for (let s = 0; s < 6; s++) {
        const fret = pitches[i] - GUITAR_STRINGS[s];
        if (fret < 0 || fret > MAX_FRET || used.has(s)) continue;
        used.add(s); cur.push({ string: s + 1, fret });
        search(i + 1);
        cur.pop(); used.delete(s);
      }
    };
    search(0);
    // accord injouable tel quel : on retire des notes du milieu jusqu'à trouver un doigté
    while (!best && pitches.length > 1) { pitches.splice(Math.floor(pitches.length / 2), 1); search(0); }
    if (!best) { out.push({ start: ev.start, dur: ev.dur, pitches: [] }); continue; }
    const tab: TabPosition[] = best;
    const frets = tab.filter((c) => c.fret > 0).map((c) => c.fret);
    if (frets.length) hand += 0.5 * (frets.reduce((a, b) => a + b, 0) / frets.length - hand);
    // ordre grave → aigu, comme les hauteurs
    const order = pitches.map((p, i) => ({ p, t: tab[i] })).sort((a, b) => a.p - b.p);
    out.push({ start: ev.start, dur: ev.dur, pitches: order.map((o) => o.p), tab: order.map((o) => o.t) });
  }
  return out;
}
