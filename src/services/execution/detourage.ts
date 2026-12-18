// Détourage : le sujet de chaque photo est séparé du fond (U²-Net p, sur l'appareil), puis posé sur un
// fond transparent (PNG) ou blanc (JPEG).

import { calculer } from '../calcul';
import type { ExecutionService } from '../types';
import { toileDe, versBlob } from '../outils';

const COTE = 320, MAX = 2048;

export const executer: ExecutionService = async ({ entrees, reglages, avancer }) => {
  const photos: HTMLCanvasElement[] = [];
  for (let i = 0; i < entrees.length; i++) {
    avancer(0.02 * (i / entrees.length), 'Préparation des photos');
    photos.push(await toileDe(entrees[i], MAX));
  }
  const images = photos.map((p) => {
    const t = document.createElement('canvas');
    t.width = t.height = COTE;
    const ctx = t.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(p, 0, 0, COTE, COTE);
    return ctx.getImageData(0, 0, COTE, COTE).data;
  });
  const masques = await calculer<Uint8Array[]>({ type: 'detourage', images, cote: COTE }, images.map((i) => i.buffer), (f, m) => avancer(0.03 + 0.87 * f, m));
  avancer(0.92, 'Création des images');
  const blanc = reglages.fond === 'blanc';
  const fichiers = [];
  for (let k = 0; k < photos.length; k++) {
    const photo = photos[k];
    const petit = document.createElement('canvas');
    petit.width = petit.height = COTE;
    const alpha = new ImageData(COTE, COTE);
    for (let i = 0; i < COTE * COTE; i++) alpha.data[i * 4 + 3] = masques[k][i];
    petit.getContext('2d')!.putImageData(alpha, 0, 0);
    const toile = document.createElement('canvas');
    toile.width = photo.width;
    toile.height = photo.height;
    const ctx = toile.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(petit, 0, 0, photo.width, photo.height); // le masque, agrandi à la taille de la photo
    ctx.globalCompositeOperation = 'source-in';
    ctx.drawImage(photo, 0, 0);
    if (blanc) {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, toile.width, toile.height);
    }
    const suffixe = photos.length > 1 ? `-${k + 1}` : '';
    fichiers.push({
      nom: `photo-detouree${suffixe}.${blanc ? 'jpg' : 'png'}`,
      libelle: photos.length > 1 ? `Photo ${k + 1}` : 'Photo détourée',
      blob: await versBlob(toile, blanc ? 'image/jpeg' : 'image/png', 0.92),
    });
  }
  return { fichiers, infos: { Photos: String(photos.length), Fond: blanc ? 'blanc' : 'transparent' } };
};
