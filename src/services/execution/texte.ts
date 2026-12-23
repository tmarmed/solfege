// Texte d'une photo : le texte de chaque page est lu sur l'appareil (Tesseract, le même outil qu'À retenir).

import { lirePages, preparerPhoto } from '../../socle/navigateur/lecture';
import type { ExecutionService } from '../types';

const LANGUES: Record<string, string> = { 'fra+eng': 'français', eng: 'anglais', ara: 'arabe', 'ara+fra': 'arabe et français' };

export const executer: ExecutionService = async ({ entrees, reglages, titre, avancer }) => {
  const langues = LANGUES[reglages.langue] ? reglages.langue : 'fra+eng';
  avancer(0, 'Préparation des pages');
  const pages: Blob[] = [];
  for (const e of entrees) pages.push(await preparerPhoto(e));
  const textes = await lirePages(pages, (f, m) => avancer(0.02 + 0.95 * f, m), langues);
  const propres = textes.map((t) => t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
  const texte = propres.length > 1 ? propres.map((t, i) => `— Page ${i + 1} —\n\n${t}`).join('\n\n') : propres[0] ?? '';
  const mots = texte.split(/\s+/).filter((m) => m && !/^—|Page$/.test(m)).length;
  return {
    fichiers: [{ nom: 'texte.txt', libelle: 'Texte', blob: new Blob([`${titre}\n\n${texte || '(aucun texte reconnu)'}\n`], { type: 'text/plain;charset=utf-8' }) }],
    infos: { Pages: String(entrees.length), Langue: LANGUES[langues], Mots: new Intl.NumberFormat('fr-FR').format(mots) },
  };
};
