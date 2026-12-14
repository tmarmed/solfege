// Export MIDI (format 1) écrit à la main : pas de dépendance, fonctionne partout.

import type { Score } from './score';

function varLen(n: number): number[] {
  const out = [n & 0x7f];
  while ((n >>= 7) > 0) out.unshift((n & 0x7f) | 0x80);
  return out;
}
function chunk(id: string, data: number[]): number[] {
  const len = data.length;
  return [...id].map((c) => c.charCodeAt(0)).concat([(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255], data);
}

export function toMidi(score: Score, only?: string): Uint8Array {
  const { layout } = score;
  const parts = only ? score.parts.filter((p) => p.id === only) : score.parts;
  const PPQ = 480;
  const tick = PPQ / 4; // une double croche
  const quarterBpm = layout.unitsPerBeat === 6 ? layout.bpm * 1.5 : layout.bpm;
  const usPerQuarter = Math.round(60e6 / quarterBpm);
  const tracks: number[][] = [];
  const meta: number[] = [];
  meta.push(0, 0xff, 0x51, 3, (usPerQuarter >> 16) & 255, (usPerQuarter >> 8) & 255, usPerQuarter & 255);
  meta.push(0, 0xff, 0x58, 4, layout.meter.numerator, Math.log2(layout.meter.denominator), 24, 8);
  meta.push(0, 0xff, 0x2f, 0);
  tracks.push(meta);
  // Une levée raccourcit la première mesure : on décale pour que les mesures tombent juste.
  const shift = (layout.unitsPerMeasure - layout.firstMeasureUnits) % layout.unitsPerMeasure;
  let channel = 0;
  for (const p of parts) {
    const ch = p.family === 'batterie' ? 9 : channel === 9 ? ++channel : channel;
    if (p.family !== 'batterie') channel++;
    const evs: { t: number; on: boolean; pitch: number; vel: number }[] = [];
    for (const n of p.notes) {
      const t0 = (n.start + shift) * tick, t1 = (n.start + n.dur + shift) * tick - 5;
      evs.push({ t: t0, on: true, pitch: n.pitch, vel: Math.max(30, Math.min(120, Math.round(50 + n.amplitude * 70))) });
      evs.push({ t: Math.max(t0 + 1, t1), on: false, pitch: n.pitch, vel: 0 });
    }
    evs.sort((a, b) => a.t - b.t || (a.on ? 1 : 0) - (b.on ? 1 : 0));
    const data: number[] = [];
    const name = [...new TextEncoder().encode(p.name)];
    data.push(0, 0xff, 0x03, ...varLen(name.length), ...name);
    data.push(0, 0xc0 | ch, p.midiProgram);
    let last = 0;
    for (const e of evs) {
      data.push(...varLen(Math.round(e.t - last)), (e.on ? 0x90 : 0x80) | ch, e.pitch, e.vel);
      last = Math.round(e.t);
    }
    data.push(0, 0xff, 0x2f, 0);
    tracks.push(data);
  }
  const header = chunk('MThd', [0, 1, 0, tracks.length, (PPQ >> 8) & 255, PPQ & 255]);
  let all = header;
  for (const t of tracks) all = all.concat(chunk('MTrk', t));
  return new Uint8Array(all);
}
