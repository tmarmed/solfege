// Livret photo : une couverture puis une photo par page (A5), en deux PDF : un à lire à l'écran, et un à
// imprimer sur A4 en recto-verso (pages placées pour qu'une fois pliées, elles se suivent).

import type { jsPDF as JsPDF } from 'jspdf';
import type { ExecutionService } from '../types';
import { contenir, toileDe, versBlob } from '../outils';

const PAGE = { l: 148, h: 210 };
const MARGE = 10;

type Page = { type: 'couverture' } | { type: 'photo'; index: number } | { type: 'blanche' };

/** Ordre des pages sur les faces A4 d'un livret plié de `n` pages (n multiple de 4) : [gauche, droite]. */
export function imposition(n: number): [number, number][] {
  const faces: [number, number][] = [];
  for (let f = 0; f < n / 4; f++) {
    faces.push([n - 1 - 2 * f, 2 * f]);
    faces.push([2 * f + 1, n - 2 - 2 * f]);
  }
  return faces;
}

export const executer: ExecutionService = async ({ entrees, reglages, titre, avancer }) => {
  const { jsPDF } = await import('jspdf');
  const photos: { donnees: Uint8Array; l: number; h: number }[] = [];
  for (let i = 0; i < entrees.length; i++) {
    avancer((i / entrees.length) * 0.8, `Préparation de la photo ${i + 1} sur ${entrees.length}`);
    const toile = await toileDe(entrees[i], 1800);
    photos.push({ donnees: new Uint8Array(await (await versBlob(toile, 'image/jpeg', 0.85)).arrayBuffer()), l: toile.width, h: toile.height });
  }
  const pages: Page[] = [{ type: 'couverture' }, ...photos.map((_, index) => ({ type: 'photo' as const, index }))];
  while (pages.length % 4 !== 0) pages.push({ type: 'blanche' });
  const n = pages.length;
  const titreCouverture = (reglages.couverture ?? '').trim() || titre;
  const pleine = reglages.fond === 'pleine';

  const dessiner = (pdf: JsPDF, page: Page, numero: number, x: number) => {
    if (page.type === 'blanche') return;
    if (page.type === 'couverture') {
      if (photos[0]) {
        const p = contenir(photos[0].l, photos[0].h, { x: x + MARGE, y: 40, l: PAGE.l - 2 * MARGE, h: 120 });
        pdf.addImage(photos[0].donnees, 'JPEG', p.x, p.y, p.l, p.h);
      }
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(20);
      pdf.text(pdf.splitTextToSize(titreCouverture, PAGE.l - 2 * MARGE), x + PAGE.l / 2, 178, { align: 'center' });
      return;
    }
    const photo = photos[page.index];
    const cadre = pleine ? { x, y: 0, l: PAGE.l, h: PAGE.h } : { x: x + MARGE, y: MARGE, l: PAGE.l - 2 * MARGE, h: PAGE.h - 2 * MARGE - 8 };
    const p = contenir(photo.l, photo.h, cadre);
    pdf.addImage(photo.donnees, 'JPEG', p.x, p.y, p.l, p.h);
    if (reglages.legendes === 'numero' && !pleine) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.text(String(numero + 1), x + PAGE.l / 2, PAGE.h - 6, { align: 'center' });
    }
  };

  avancer(0.85, 'Livret à lire');
  const lire = new jsPDF({ unit: 'mm', format: [PAGE.l, PAGE.h], compress: true });
  pages.forEach((p, i) => { if (i > 0) lire.addPage([PAGE.l, PAGE.h]); dessiner(lire, p, i, 0); });

  avancer(0.92, 'Livret à imprimer');
  const imprimer = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
  imposition(n).forEach(([g, d], i) => {
    if (i > 0) imprimer.addPage('a4', 'landscape');
    dessiner(imprimer, pages[g], g, 0);
    dessiner(imprimer, pages[d], d, PAGE.l);
    // Repères de pliage, en pointillés, en haut et en bas.
    imprimer.setDrawColor(220);
    imprimer.setLineDashPattern([1, 2], 0);
    imprimer.line(PAGE.l, 0, PAGE.l, 4);
    imprimer.line(PAGE.l, PAGE.h - 4, PAGE.l, PAGE.h);
  });
  return {
    fichiers: [
      { nom: 'livret-a-imprimer.pdf', libelle: 'Livret à imprimer', blob: imprimer.output('blob') },
      { nom: 'livret-a-lire.pdf', libelle: 'Livret à lire', blob: lire.output('blob') },
    ],
    infos: {
      Photos: String(photos.length),
      'Pages du livret': String(n),
      'Feuilles A4': String(n / 4),
      Impression: 'recto-verso, retourner sur le bord court, puis plier en deux',
    },
  };
};
