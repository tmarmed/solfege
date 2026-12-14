// À retenir — lire le texte d'une photo, sur l'appareil : Tesseract (libre, Apache-2.0), en français.
// Les fichiers du moteur et de la langue sont servis par l'application elle-même (public/ocr/,
// copiés depuis npm par scripts/copy-assets.mjs) : rien n'est envoyé sur Internet.

import type { Worker } from 'tesseract.js';
import { fetchModel } from '../socle/modeles';
import { lireVocabulaire, proximiteDe } from './vocabulaire';
import type { Proximite } from './analyse';

const base = () => new URL(import.meta.env.BASE_URL, window.location.href).href;

let moteur: Promise<Worker> | null = null;
let suivi: (fraction: number) => void = () => {};

function ouvrir(): Promise<Worker> {
  return (moteur ??= (async () => {
    const { createWorker } = await import('tesseract.js');
    // La langue passe par le téléchargement commun des modèles (livrée en morceaux là où l'hébergement
    // refuse les fichiers binaires, comme sur un lien Claude), puis est déposée là où Tesseract range
    // ses langues dans le navigateur (idb-keyval, clé « ./fra.traineddata ») : il la lit sans la télécharger.
    const { get, set } = await import('idb-keyval');
    if ((await get('./fra.traineddata').catch(() => undefined)) === undefined) {
      await set('./fra.traineddata', new Uint8Array(await fetchModel(`${base()}ocr/fra.traineddata.gz`, 'Lecture du français', () => {})));
    }
    return createWorker('fra', 1, {
      workerPath: `${base()}ocr/worker.min.js`,
      corePath: `${base()}ocr/`,
      langPath: `${base()}ocr/`,
      workerBlobURL: false,
      logger: (m) => { if (m.status === 'recognizing text') suivi(m.progress); },
    });
  })().catch((e) => { moteur = null; throw e; }));
}

/** Côté le plus long d'une page avant lecture : assez pour lire, pas trop pour un téléphone. */
const COTE_MAX = 2200;

/** Réduit une photo de téléphone (souvent 12 millions de points) : lecture plus rapide, envoi plus léger. */
export async function preparerPhoto(photo: Blob): Promise<Blob> {
  try {
    const image = await createImageBitmap(photo);
    const echelle = Math.min(1, COTE_MAX / Math.max(image.width, image.height));
    if (echelle === 1 && photo.type === 'image/jpeg') { image.close(); return photo; }
    const toile = document.createElement('canvas');
    toile.width = Math.round(image.width * echelle);
    toile.height = Math.round(image.height * echelle);
    toile.getContext('2d')!.drawImage(image, 0, 0, toile.width, toile.height);
    image.close();
    return await new Promise<Blob>((ok, non) => toile.toBlob((b) => (b ? ok(b) : non(new Error('Photo illisible.'))), 'image/jpeg', 0.85));
  } catch {
    throw new Error('Cette photo ne peut pas être ouverte par le navigateur. Essayez en JPEG ou en PNG.');
  }
}

/** Texte de chaque page, dans l'ordre. `avance` : de 0 à 1, avec la page en cours. */
export async function lirePages(pages: Blob[], avance: (fraction: number, message: string) => void): Promise<string[]> {
  avance(0, 'Préparation de l’outil de lecture');
  const w = await ouvrir();
  const textes: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const message = pages.length > 1 ? `Lecture de la page ${i + 1} sur ${pages.length}` : 'Lecture de la page';
    suivi = (f) => avance((i + f) / pages.length, message);
    avance(i / pages.length, message);
    textes.push((await w.recognize(pages[i])).data.text);
  }
  suivi = () => {};
  avance(1, 'Lecture terminée');
  return textes;
}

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
