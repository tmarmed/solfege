// Outils communs aux services : photos (réduire, JPEG, placer dans un cadre), son (décoder, WAV), durée.

import { creerContexteAudio } from '../socle/navigateur/audio';

/** Ouvre une photo (dans le bon sens) et la réduit à `max` points sur son plus grand côté. */
export async function toileDe(photo: Blob, max: number): Promise<HTMLCanvasElement> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`La photo « ${(photo as File).name ?? ''} » ne peut pas être ouverte par le navigateur. Essayez en JPEG ou en PNG.`);
  }
  const echelle = Math.min(1, max / Math.max(image.width, image.height));
  const toile = document.createElement('canvas');
  toile.width = Math.max(1, Math.round(image.width * echelle));
  toile.height = Math.max(1, Math.round(image.height * echelle));
  const ctx = toile.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, toile.width, toile.height);
  image.close();
  return toile;
}

export function versBlob(toile: HTMLCanvasElement, type: 'image/jpeg' | 'image/png', qualite = 0.85): Promise<Blob> {
  return new Promise((ok, non) => toile.toBlob((b) => (b ? ok(b) : non(new Error('Création de l’image impossible.'))), type, qualite));
}

/** Place un rectangle l × h dans un cadre, sans le déformer, centré. */
export function contenir(l: number, h: number, cadre: { x: number; y: number; l: number; h: number }) {
  const e = Math.min(cadre.l / l, cadre.h / h);
  return { x: cadre.x + (cadre.l - l * e) / 2, y: cadre.y + (cadre.h - h * e) / 2, l: l * e, h: h * e };
}

/** Décode un son (MP3, WAV, M4A, vidéo…) : `canaux` voies au plus, à la fréquence demandée. */
export async function decoderSon(fichier: Blob, canaux = 2, frequence = 44100): Promise<{ canaux: Float32Array[]; frequence: number; duree: number }> {
  const ctx = creerContexteAudio(frequence);
  try {
    const son = await ctx.decodeAudioData(await fichier.arrayBuffer());
    const sortie: Float32Array[] = [];
    for (let c = 0; c < Math.min(canaux, son.numberOfChannels); c++) sortie.push(new Float32Array(son.getChannelData(c)));
    return { canaux: sortie, frequence: son.sampleRate, duree: son.duration };
  } catch {
    throw new Error(`Le fichier « ${(fichier as File).name ?? ''} » ne peut pas être lu par le navigateur. Essayez un MP3, WAV ou M4A.`);
  } finally {
    void ctx.close().catch(() => {});
  }
}

/** Fichier WAV 16 bits, mono ou stéréo. */
export function wav(canaux: Float32Array[], frequence: number): Blob {
  const n = canaux[0].length, c = canaux.length;
  const tampon = new ArrayBuffer(44 + n * c * 2);
  const v = new DataView(tampon);
  const ecrire = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  ecrire(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); ecrire(8, 'WAVE'); ecrire(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, frequence, true);
  v.setUint32(28, frequence * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true);
  ecrire(36, 'data'); v.setUint32(40, n * c * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < c; k++) {
      const x = Math.max(-1, Math.min(1, canaux[k][i]));
      v.setInt16(o, x < 0 ? x * 32768 : x * 32767, true);
      o += 2;
    }
  }
  return new Blob([tampon], { type: 'audio/wav' });
}

/** « 42 s », « 3 min 05 s ». */
export function duree(secondes: number): string {
  const t = Math.round(secondes);
  return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`;
}

export const megaoctets = (octets: number) => `${(octets / 1e6).toFixed(1).replace('.', ',')} Mo`;
