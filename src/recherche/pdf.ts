// Recherche de travail — le CV adapté, mis en page en PDF (jsPDF, sur l'appareil, sans IA).

import type { CvAdapte } from './ia';

export async function cvEnPdf(cv: CvAdapte): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const marge = 18;
  const largeur = 210 - 2 * marge;
  let y = 20;
  const place = (h: number) => { if (y + h > 280) { doc.addPage(); y = 20; } };
  const ecrire = (texte: string, taille: number, style: 'normal' | 'bold' = 'normal', couleur: [number, number, number] = [27, 35, 48], retrait = 0) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(taille);
    doc.setTextColor(...couleur);
    const lignes = doc.splitTextToSize(texte, largeur - retrait) as string[];
    const h = taille * 0.42;
    for (const l of lignes) { place(h); doc.text(l, marge + retrait, y); y += h; }
  };
  const rubrique = (titre: string) => {
    y += 4; place(10);
    ecrire(titre.toUpperCase(), 11, 'bold', [26, 115, 232]);
    doc.setDrawColor(26, 115, 232); doc.line(marge, y - 2.5, marge + largeur, y - 2.5); y += 2;
  };

  ecrire(cv.nom, 20, 'bold');
  ecrire(cv.titre, 13, 'bold', [26, 115, 232]);
  if (cv.contact) ecrire(cv.contact, 9.5, 'normal', [107, 118, 134]);
  if (cv.profil) { y += 3; ecrire(cv.profil, 10.5); }

  if (cv.experiences.length) rubrique('Expériences');
  for (const e of cv.experiences) {
    y += 2;
    ecrire(`${e.poste} — ${e.entreprise}`, 11, 'bold');
    if (e.periode) ecrire(e.periode, 9.5, 'normal', [107, 118, 134]);
    for (const p of e.points) ecrire(`•  ${p}`, 10, 'normal', [27, 35, 48], 2);
  }
  if (cv.competences.length) { rubrique('Compétences'); ecrire(cv.competences.join(' · '), 10); }
  if (cv.formation.length) { rubrique('Formation'); for (const f of cv.formation) ecrire(`•  ${f}`, 10, 'normal', [27, 35, 48], 2); }
  if (cv.langues.length) { rubrique('Langues'); ecrire(cv.langues.join(' · '), 10); }
  return doc.output('blob');
}
