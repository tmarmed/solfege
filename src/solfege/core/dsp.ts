// Outils de traitement du signal : mono, rééchantillonnage, FFT.

export function toMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i];
  const k = 1 / channels.length;
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/** Rééchantillonnage par sinus cardinal fenêtré (qualité suffisante pour l'analyse). */
export function resample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = to / from;
  const outLen = Math.floor(input.length * ratio);
  const out = new Float32Array(outLen);
  const cutoff = Math.min(1, ratio) * 0.95;
  const half = 16;
  const scale = cutoff;
  for (let i = 0; i < outLen; i++) {
    const pos = i / ratio;
    const center = Math.floor(pos);
    let acc = 0;
    const span = Math.ceil(half / cutoff);
    const lo = Math.max(0, center - span + 1);
    const hi = Math.min(input.length - 1, center + span);
    for (let j = lo; j <= hi; j++) {
      const x = (j - pos) * cutoff;
      const ax = Math.abs(x);
      if (ax >= half) continue;
      const sinc = ax < 1e-8 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / half);
      acc += input[j] * sinc * w;
    }
    out[i] = acc * scale;
  }
  return out;
}

/** FFT radix 2 en place. */
export function fftInPlace(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = i + k + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** Spectrogramme d'amplitude : renvoie les trames (nFft/2+1 valeurs chacune). */
export function magnitudeSpectrogram(x: Float32Array, nFft: number, hop: number): { frames: Float32Array[]; bins: number } {
  const win = new Float32Array(nFft);
  for (let i = 0; i < nFft; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / nFft);
  const bins = nFft / 2 + 1;
  const frames: Float32Array[] = [];
  const re = new Float32Array(nFft), im = new Float32Array(nFft);
  // Trame t centrée sur t*hop.
  const nFrames = Math.floor(x.length / hop) + 1;
  for (let t = 0; t < nFrames; t++) {
    const start = t * hop - nFft / 2;
    for (let i = 0; i < nFft; i++) {
      const j = start + i;
      re[i] = j >= 0 && j < x.length ? x[j] * win[i] : 0;
      im[i] = 0;
    }
    fftInPlace(re, im);
    const mag = new Float32Array(bins);
    for (let k = 0; k < bins; k++) mag[k] = Math.hypot(re[k], im[k]);
    frames.push(mag);
  }
  return { frames, bins };
}

export function rms(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, x.length));
}
