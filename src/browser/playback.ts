// Écoute de la partition : un petit synthétiseur (Web Audio) rejoue les notes transcrites,
// pour comparer à l'oreille avec le morceau d'origine.

import type { Score } from '../core/score';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let finTimer: number | undefined;
let debut = 0;

let deverrouille = false;

/** Un court silence au format WAV, joué par un vrai élément audio. */
function silenceWav(): string {
  const sr = 8000, n = 400;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const txt = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

/**
 * À appeler DANS le clic de l'utilisateur, avant tout chargement : certains navigateurs (Safari sur iPhone,
 * iPad et Mac) n'autorisent le son que s'il est démarré pendant le geste. Sur iPhone, le son produit par la
 * page est aussi coupé par le bouton « silencieux » tant qu'un vrai fichier audio n'a pas été joué : on joue
 * donc un court silence, ce qui fait passer la page en mode « lecture ».
 */
export function unlockAudio(): void {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  try {
    ctx ??= new Ctx();
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    // un échantillon silencieux joué tout de suite : débloque le contexte sur les anciens Safari
    const b = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.connect(ctx.destination);
    src.start(0);
  } catch { /* pas de son dans ce navigateur */ }
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  try { if (session) session.type = 'playback'; } catch { /* ignoré */ }
  if (deverrouille) return;
  deverrouille = true;
  try {
    const url = silenceWav();
    const a = new Audio(url);
    a.setAttribute('playsinline', '');
    void a.play().catch(() => { deverrouille = false; }).finally(() => setTimeout(() => URL.revokeObjectURL(url), 2000));
  } catch { deverrouille = false; }
}

export function stopPlayback(): void {
  window.clearTimeout(finTimer);
  if (master) { try { master.disconnect(); } catch { /* déjà coupé */ } master = null; }
}

type Timbre = 'clavier' | 'basse' | 'voix' | 'batterie';
interface NoteJouee { start: number; dur: number; pitch: number; vel: number; timbre: Timbre }

/** Joue la partition (ou une seule partie). Renvoie la durée en secondes. */
export function playScore(score: Score, only: string | undefined, onEnd: () => void): number {
  const { layout } = score;
  const secPerUnit = 60 / layout.bpm / layout.unitsPerBeat;
  const notes: NoteJouee[] = [];
  for (const part of score.parts) {
    if (only && part.id !== only) continue;
    const timbre: Timbre = part.family === 'batterie' ? 'batterie' : part.family === 'basse' ? 'basse' : part.family === 'voix' ? 'voix' : 'clavier';
    for (const n of part.notes) notes.push({ start: n.start * secPerUnit, dur: n.dur * secPerUnit, pitch: n.pitch, vel: Math.min(1, n.amplitude), timbre });
  }
  return playNotes(notes, onEnd);
}

/** Lit un fichier MIDI standard (format 0 ou 1) : notes, tempo, instruments. */
export function parseMidi(data: Uint8Array): NoteJouee[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (o: number) => String.fromCharCode(data[o], data[o + 1], data[o + 2], data[o + 3]);
  if (tag(0) !== 'MThd') throw new Error('Ce fichier n’est pas un fichier MIDI.');
  const nTracks = view.getUint16(10), division = view.getUint16(12);
  if (division & 0x8000) throw new Error('Format MIDI non pris en charge.');
  let pos = 8 + view.getUint32(4);
  const tempos: { tick: number; us: number }[] = [];
  const brutes: { tick: number; end: number; pitch: number; vel: number; ch: number }[] = [];
  const programmes = new Map<number, number>();
  for (let t = 0; t < nTracks && pos + 8 <= data.length; t++) {
    const len = view.getUint32(pos + 4);
    let p = pos + 8;
    const fin = p + len;
    pos = fin;
    if (tag(p - 8) !== 'MTrk') continue;
    let tick = 0, status = 0;
    const ouvertes = new Map<number, { tick: number; vel: number }>();
    const varLen = () => { let v = 0; for (;;) { const b = data[p++]; v = (v << 7) | (b & 0x7f); if (!(b & 0x80)) return v; } };
    while (p < fin) {
      tick += varLen();
      let b = data[p];
      if (b & 0x80) { status = b; p++; } else b = status;
      if (status === 0xff) {
        const type = data[p++], l = varLen();
        if (type === 0x51 && l === 3) tempos.push({ tick, us: (data[p] << 16) | (data[p + 1] << 8) | data[p + 2] });
        p += l;
      } else if (status === 0xf0 || status === 0xf7) {
        p += varLen();
      } else {
        const kind = status & 0xf0, ch = status & 0x0f;
        const d1 = data[p++];
        const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : data[p++];
        if (kind === 0xc0) programmes.set(ch, d1);
        const cle = (ch << 8) | d1;
        if (kind === 0x90 && d2 > 0) ouvertes.set(cle, { tick, vel: d2 });
        else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
          const o = ouvertes.get(cle);
          if (o) { brutes.push({ tick: o.tick, end: tick, pitch: d1, vel: o.vel, ch }); ouvertes.delete(cle); }
        }
      }
    }
  }
  tempos.sort((x, y) => x.tick - y.tick);
  if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, us: 500000 });
  const secondes = (tick: number) => {
    let s = 0;
    for (let i = 0; i < tempos.length; i++) {
      const jusqua = i + 1 < tempos.length ? Math.min(tick, tempos[i + 1].tick) : tick;
      if (jusqua > tempos[i].tick) s += ((jusqua - tempos[i].tick) / division) * (tempos[i].us / 1e6);
      if (i + 1 >= tempos.length || tick <= tempos[i + 1].tick) break;
    }
    return s;
  };
  return brutes.map((n) => {
    const prog = programmes.get(n.ch) ?? 0;
    const timbre: Timbre = n.ch === 9 ? 'batterie' : prog >= 32 && prog <= 39 ? 'basse' : prog >= 52 && prog <= 54 ? 'voix' : 'clavier';
    const start = secondes(n.tick);
    return { start, dur: Math.max(0.05, secondes(n.end) - start), pitch: n.pitch, vel: n.vel / 127, timbre };
  });
}

/** Joue un fichier MIDI avec le synthétiseur intégré. Renvoie la durée en secondes. */
export function playMidi(data: Uint8Array, onEnd: () => void): number {
  return playNotes(parseMidi(data), onEnd);
}

function playNotes(notes: NoteJouee[], onEnd: () => void, from = 0): number {
  stopPlayback();
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx ??= new Ctx();
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  const ac = ctx;
  const out = ac.createGain();
  out.gain.value = 0.5;
  out.connect(ac.destination);
  master = out;
  const t0 = ac.currentTime + 0.15 - from;
  debut = t0;
  let end = 0;
  // bruit blanc partagé pour la batterie
  const noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.2), ac.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  for (const n of notes) {
    end = Math.max(end, n.start + Math.max(0.08, n.dur));
    if (n.start + 0.02 < from) continue;
    const start = t0 + n.start;
    const dur = Math.max(0.08, n.dur);
    const vel = 0.12 + 0.2 * Math.min(1, n.vel);
    end = Math.max(end, n.start + dur);
    const g = ac.createGain();
    g.connect(out);
    if (n.timbre === 'batterie') {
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
    o.type = n.timbre === 'basse' ? 'sine' : n.timbre === 'voix' ? 'sawtooth' : 'triangle';
    o.frequency.value = 440 * Math.pow(2, (n.pitch - 69) / 12);
    const sustained = n.timbre === 'voix' || n.timbre === 'basse';
    const peak = vel * (n.timbre === 'voix' ? 0.5 : n.timbre === 'basse' ? 1.6 : 1);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + 0.012);
    if (sustained) g.gain.setValueAtTime(peak, start + Math.max(0.02, dur - 0.04));
    else g.gain.exponentialRampToValueAtTime(peak * 0.25, start + Math.max(0.05, dur)); // son qui s'éteint (piano, guitare)
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur + 0.06);
    o.connect(g); o.start(start); o.stop(start + dur + 0.08);
  }
  finTimer = window.setTimeout(() => { stopPlayback(); onEnd(); }, (end - from + 0.4) * 1000);
  return end;
}

/** Durée (s) d'une suite de notes MIDI. */
export function midiDuration(data: Uint8Array): number {
  return parseMidi(data).reduce((m, n) => Math.max(m, n.start + n.dur), 0);
}

/**
 * Lecteur MIDI pilotable (fenêtre plein écran) : lecture depuis une position, pause, position courante.
 * Un seul lecteur joue à la fois.
 */
export class MidiPlayer {
  private notes: NoteJouee[];
  readonly duration: number;
  private pos = 0;
  playing = false;
  private onChange: () => void;
  constructor(data: Uint8Array, onChange: () => void) {
    this.onChange = onChange;
    this.notes = parseMidi(data);
    this.duration = this.notes.reduce((m, n) => Math.max(m, n.start + n.dur), 0);
  }
  play(from = this.pos) {
    this.pos = from >= this.duration - 0.05 ? 0 : from;
    playNotes(this.notes, () => { this.playing = false; this.pos = 0; this.onChange(); }, this.pos);
    this.playing = true;
    this.onChange();
  }
  pause() {
    if (!this.playing) return;
    this.pos = this.position();
    stopPlayback();
    this.playing = false;
    this.onChange();
  }
  seek(t: number) {
    const was = this.playing;
    if (was) stopPlayback();
    this.pos = Math.max(0, Math.min(this.duration, t));
    if (was) this.play(this.pos); else this.onChange();
  }
  position(): number {
    if (!this.playing || !ctx) return this.pos;
    return Math.max(0, Math.min(this.duration, ctx.currentTime - debut));
  }
  stop() { if (this.playing) stopPlayback(); this.playing = false; }
}
