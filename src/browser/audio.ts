// Outils audio communs à toute l'application (lecture, enregistrement, analyse).

/** Constructeur du contexte audio du navigateur (Safari ancien : préfixe « webkit »). */
export function AudioContextNavigateur(): typeof AudioContext {
  return window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
}

/** Crée un contexte audio (fréquence d'échantillonnage imposée si donnée). */
export function creerContexteAudio(sampleRate?: number): AudioContext {
  const Ctx = AudioContextNavigateur();
  return sampleRate ? new Ctx({ sampleRate }) : new Ctx();
}

/** Encode un son mono en WAV 16 bits (normalisé si trop fort). */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const txt = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, samples.length * 2, true);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const k = peak > 0.95 ? 0.95 / peak : 1;
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, Math.round(samples[i] * k * 32767))), true);
  return new Blob([buf], { type: 'audio/wav' });
}

/** Décode un texte base64 en octets. */
export function base64VersOctets(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
