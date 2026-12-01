// Écoute de la partition : un petit synthétiseur (Web Audio) rejoue les notes transcrites,
// pour comparer à l'oreille avec le morceau d'origine.

import type { Score } from '../core/score';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let finTimer: number | undefined;

export function stopPlayback(): void {
  window.clearTimeout(finTimer);
  if (master) { try { master.disconnect(); } catch { /* déjà coupé */ } master = null; }
}

/** Joue la partition (ou une seule partie). Renvoie la durée en secondes. */
export function playScore(score: Score, only: string | undefined, onEnd: () => void): number {
  stopPlayback();
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx ??= new Ctx();
  void ctx.resume();
  const ac = ctx;
  const out = ac.createGain();
  out.gain.value = 0.5;
  out.connect(ac.destination);
  master = out;
  const { layout } = score;
  const secPerUnit = 60 / layout.bpm / layout.unitsPerBeat;
  const t0 = ac.currentTime + 0.15;
  let end = 0;
  // bruit blanc partagé pour la batterie
  const noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.2), ac.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  for (const part of score.parts) {
    if (only && part.id !== only) continue;
    for (const n of part.notes) {
      const start = t0 + n.start * secPerUnit;
      const dur = Math.max(0.08, n.dur * secPerUnit);
      const vel = 0.12 + 0.2 * Math.min(1, n.amplitude);
      end = Math.max(end, n.start * secPerUnit + dur);
      const g = ac.createGain();
      g.connect(out);
      if (part.family === 'batterie') {
        if (n.pitch === 36) {
          // grosse caisse : sinus qui descend
          const o = ac.createOscillator();
          o.frequency.setValueAtTime(120, start);
          o.frequency.exponentialRampToValueAtTime(45, start + 0.12);
          g.gain.setValueAtTime(vel * 2.5, start);
          g.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
          o.connect(g); o.start(start); o.stop(start + 0.18);
        } else {
          const src = ac.createBufferSource();
          src.buffer = noise;
          const f = ac.createBiquadFilter();
          f.type = n.pitch === 42 ? 'highpass' : 'bandpass';
          f.frequency.value = n.pitch === 42 ? 7000 : 1800;
          const len = n.pitch === 42 ? 0.04 : 0.12;
          g.gain.setValueAtTime(vel * (n.pitch === 42 ? 0.6 : 1.6), start);
          g.gain.exponentialRampToValueAtTime(0.001, start + len);
          src.connect(f); f.connect(g); src.start(start); src.stop(start + len + 0.02);
        }
        continue;
      }
      const o = ac.createOscillator();
      o.type = part.family === 'basse' ? 'sine' : part.family === 'voix' ? 'sawtooth' : 'triangle';
      o.frequency.value = 440 * Math.pow(2, (n.pitch - 69) / 12);
      const sustained = part.family === 'voix' || part.family === 'basse';
      const peak = vel * (part.family === 'voix' ? 0.5 : part.family === 'basse' ? 1.6 : 1);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(peak, start + 0.012);
      if (sustained) g.gain.setValueAtTime(peak, start + Math.max(0.02, dur - 0.04));
      else g.gain.exponentialRampToValueAtTime(peak * 0.25, start + Math.max(0.05, dur)); // son qui s'éteint (piano, guitare)
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur + 0.06);
      o.connect(g); o.start(start); o.stop(start + dur + 0.08);
    }
  }
  finTimer = window.setTimeout(() => { stopPlayback(); onEnd(); }, (end + 0.4) * 1000);
  return end;
}
