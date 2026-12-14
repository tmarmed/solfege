// À retenir : le vocabulaire français (sens des mots), pour relier les questions aux points du cours.
// La lecture du texte des photos (Tesseract) est dans le socle : src/socle/navigateur/lecture.ts.

import { fetchModel } from '../socle/modeles';
import { lireVocabulaire, proximiteDe } from './vocabulaire';
import type { Proximite } from './analyse';

const base = () => new URL(import.meta.env.BASE_URL, window.location.href).href;

let vocabulaire: Promise<Proximite> | null = null;

/** Vocabulaire français (sens des mots), chargé une fois : ~5 Mo. Sans lui, seuls les mots identiques comptent. */
export function chargerProximite(): Promise<Proximite | undefined> {
  vocabulaire ??= (async () => {
    const dossier = `${base()}models/aretenir/`;
    const [mots, vecteurs] = await Promise.all([
      // Texte : servi partout tel quel. Vecteurs : binaires, livrés en morceaux sur un lien Claude.
      fetch(`${dossier}mots-fr.txt`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); }),
      fetchModel(`${dossier}vecteurs-fr.bin`, 'Vocabulaire', () => {}),
    ]);
    return proximiteDe(lireVocabulaire(mots, vecteurs));
  })();
  return vocabulaire.catch(() => { vocabulaire = null; return undefined; });
}
