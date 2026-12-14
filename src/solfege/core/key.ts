// Tonalité (Krumhansl-Schmuckler) et orthographe des notes (dièses / bémols).

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export interface KeyInfo {
  /** Classe de hauteur de la tonique (0 = do). */
  tonic: number;
  mode: 'major' | 'minor';
  /** Armure : nombre de dièses (>0) ou de bémols (<0). */
  fifths: number;
  /** Nom français, ex. « La mineur ». */
  label: string;
  /** Nom anglais, ex. « A minor ». */
  english: string;
}

function correlate(hist: number[], profile: number[], shift: number): number {
  let mh = 0, mp = 0;
  for (let i = 0; i < 12; i++) { mh += hist[i]; mp += profile[i]; }
  mh /= 12; mp /= 12;
  let num = 0, dh = 0, dp = 0;
  for (let i = 0; i < 12; i++) {
    const h = hist[(i + shift) % 12] - mh, p = profile[i] - mp;
    num += h * p; dh += h * h; dp += p * p;
  }
  return dh && dp ? num / Math.sqrt(dh * dp) : 0;
}

const FR = ['Do', 'Do♯', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const FR_MINOR = ['Do', 'Do♯', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'Si♭', 'Si'];
const EN = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const EN_MINOR = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
// armure des tonalités majeures par tonique
const MAJOR_FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];

export function makeKey(tonic: number, mode: 'major' | 'minor'): KeyInfo {
  const fifths = mode === 'major' ? MAJOR_FIFTHS[tonic] : MAJOR_FIFTHS[(tonic + 3) % 12];
  return {
    tonic,
    mode,
    fifths,
    label: mode === 'major' ? `${FR[tonic]} majeur` : `${FR_MINOR[tonic]} mineur`,
    english: mode === 'major' ? `${EN[tonic]} major` : `${EN_MINOR[tonic]} minor`,
  };
}

export function detectKey(notes: { pitch: number; start: number; end: number }[]): KeyInfo {
  const hist = new Array(12).fill(0);
  for (const n of notes) hist[n.pitch % 12] += Math.min(2, Math.max(0.05, n.end - n.start));
  const total = hist.reduce((a: number, b: number) => a + b, 0) || 1;
  // 1) L'armure : la gamme (majeure) qui contient le plus de notes du morceau.
  //    En mineur, la sensible (7e degré haussé) sort de la gamme : on la compte à moitié.
  const SCALE = [0, 2, 4, 5, 7, 9, 11];
  let bestTonic = 0, bestScore = -Infinity;
  for (let t = 0; t < 12; t++) {
    let inScale = 0;
    for (const d of SCALE) inScale += hist[(t + d) % 12];
    const leading = hist[(t + 8) % 12]; // sensible du relatif mineur
    // départage : ressemblance au profil majeur ou mineur relatif
    const ks = Math.max(correlate(hist, MAJOR, t), correlate(hist, MINOR, (t + 9) % 12));
    const score = (inScale + 0.5 * leading) / total + 0.04 * ks;
    if (score > bestScore) { bestScore = score; bestTonic = t; }
  }
  // 2) Le mode : majeur ou relatif mineur, selon le profil et la présence de la sensible.
  const minorTonic = (bestTonic + 9) % 12;
  const cM = correlate(hist, MAJOR, bestTonic);
  const cm = correlate(hist, MINOR, minorTonic) + 0.6 * (hist[(bestTonic + 8) % 12] / total);
  return cm > cM ? makeKey(minorTonic, 'minor') : makeKey(bestTonic, 'major');
}

export interface Spelled { step: string; alter: number; octave: number }

const STEPS = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const STEP_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * Orthographe d'une note MIDI selon la tonalité : on choisit, sur la ligne des quintes,
 * l'écriture la plus proche de l'armure (sensible haussée en mineur).
 */
export function spellPitch(midi: number, key: KeyInfo): Spelled {
  const pc = ((midi % 12) + 12) % 12;
  const lo = key.mode === 'major' ? key.fifths - 4 : key.fifths - 3;
  // position sur la ligne des quintes (do = 0) congrue à pc*7 mod 12, dans [lo, lo+11]
  let pos = (pc * 7) % 12;
  while (pos < lo) pos += 12;
  while (pos > lo + 11) pos -= 12;
  const idx = pos + 1; // fa = 0
  const step = STEPS[((idx % 7) + 7) % 7];
  const alter = Math.floor(idx / 7);
  const octave = Math.floor((midi - alter - STEP_PC[step]) / 12) - 1;
  return { step, alter, octave };
}
