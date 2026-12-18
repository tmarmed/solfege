// Scanner : les photos de pages deviennent un PDF (gris bien contrasté, noir et blanc ou couleur).

import type { ExecutionService } from '../types';
import { contenir, megaoctets, toileDe, versBlob } from '../outils';

const PAPIER: Record<string, [number, number]> = { A4: [210, 297], Lettre: [215.9, 279.4] };

/** Gris, avec les niveaux étirés : le fond devient blanc, le texte foncé. */
function gris(ctx: CanvasRenderingContext2D, l: number, h: number) {
  const image = ctx.getImageData(0, 0, l, h), d = image.data;
  const histo = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = g;
    histo[g]++;
  }
  const total = l * h;
  let bas = 0, haut = 255, cumul = 0;
  for (let g = 0; g < 256; g++) { cumul += histo[g]; if (cumul >= total * 0.01) { bas = g; break; } }
  cumul = 0;
  for (let g = 255; g >= 0; g--) { cumul += histo[g]; if (cumul >= total * 0.05) { haut = g; break; } }
  const ecart = Math.max(1, haut - bas);
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.max(0, Math.min(255, ((d[i] - bas) * 255) / ecart));
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(image, 0, 0);
}

/** Noir et blanc : chaque point est comparé à la moyenne de ses voisins (seuil local, comme une photocopie). */
function noirEtBlanc(ctx: CanvasRenderingContext2D, l: number, h: number) {
  gris(ctx, l, h);
  const image = ctx.getImageData(0, 0, l, h), d = image.data;
  const somme = new Float64Array((l + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let ligne = 0;
    for (let x = 0; x < l; x++) {
      ligne += d[(y * l + x) * 4];
      somme[(y + 1) * (l + 1) + x + 1] = somme[y * (l + 1) + x + 1] + ligne;
    }
  }
  const r = Math.max(8, Math.round(Math.min(l, h) / 40));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < l; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(l - 1, x + r);
      const moyenne = (somme[(y1 + 1) * (l + 1) + x1 + 1] - somme[y0 * (l + 1) + x1 + 1] - somme[(y1 + 1) * (l + 1) + x0] + somme[y0 * (l + 1) + x0]) / ((x1 - x0 + 1) * (y1 - y0 + 1));
      const i = (y * l + x) * 4;
      const v = d[i] < moyenne - 12 ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  }
  ctx.putImageData(image, 0, 0);
}

export const executer: ExecutionService = async ({ entrees, reglages, avancer }) => {
  const { jsPDF } = await import('jspdf');
  const [l, h] = PAPIER[reglages.format] ?? PAPIER.A4;
  const pdf = new jsPDF({ unit: 'mm', format: [l, h], compress: true });
  for (let i = 0; i < entrees.length; i++) {
    avancer(i / entrees.length, `Page ${i + 1} sur ${entrees.length}`);
    const toile = await toileDe(entrees[i], 2000);
    const ctx = toile.getContext('2d')!;
    if (reglages.rendu === 'gris') gris(ctx, toile.width, toile.height);
    if (reglages.rendu === 'nb') noirEtBlanc(ctx, toile.width, toile.height);
    const jpeg = new Uint8Array(await (await versBlob(toile, 'image/jpeg', reglages.rendu === 'nb' ? 0.7 : 0.82)).arrayBuffer());
    if (i > 0) pdf.addPage([l, h]);
    const p = contenir(toile.width, toile.height, { x: 8, y: 8, l: l - 16, h: h - 16 });
    pdf.addImage(jpeg, 'JPEG', p.x, p.y, p.l, p.h);
  }
  avancer(1, 'Création du PDF');
  const blob = pdf.output('blob');
  return {
    fichiers: [{ nom: 'document.pdf', libelle: 'Document (PDF)', blob }],
    infos: {
      Pages: String(entrees.length),
      Format: reglages.format === 'Lettre' ? 'Lettre' : 'A4',
      Rendu: reglages.rendu === 'nb' ? 'noir et blanc' : reglages.rendu === 'couleur' ? 'couleur' : 'gris',
      Taille: megaoctets(blob.size),
    },
  };
};
