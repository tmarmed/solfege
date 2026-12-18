// Lire le texte d'une photo, sur l'appareil : Tesseract (libre, Apache-2.0). Sert à « À retenir »
// (en français) et à « Texte d'une photo » (français, anglais, arabe).
// Les fichiers du moteur et de la langue sont servis par l'application elle-même (public/ocr/,
// copiés depuis npm par scripts/copy-assets.mjs) : rien n'est envoyé sur Internet.

import type { Worker } from 'tesseract.js';
import { fetchModel } from '../modeles';

const base = () => new URL(import.meta.env.BASE_URL, window.location.href).href;

let moteur: { langues: string; worker: Promise<Worker> } | null = null;
let suivi: (fraction: number) => void = () => {};

/** Moteur de lecture pour ces langues (« fra », « fra+eng », « ara »…), gardé tant qu'elles ne changent pas. */
function ouvrir(langues: string): Promise<Worker> {
  if (moteur?.langues === langues) return moteur.worker;
  const avant = moteur?.worker;
  const worker = (async () => {
    if (avant) await avant.then((w) => w.terminate()).catch(() => {});
    const { createWorker } = await import('tesseract.js');
    // Chaque langue passe par le téléchargement commun des modèles (livrée en morceaux là où l'hébergement
    // refuse les fichiers binaires, comme sur un lien Claude), puis est déposée là où Tesseract range
    // ses langues dans le navigateur (idb-keyval, clé « ./fra.traineddata ») : il la lit sans la télécharger.
    const { get, set } = await import('idb-keyval');
    for (const langue of langues.split('+')) {
      if ((await get(`./${langue}.traineddata`).catch(() => undefined)) === undefined) {
        await set(`./${langue}.traineddata`, new Uint8Array(await fetchModel(`${base()}ocr/${langue}.traineddata.gz`, `Lecture (${langue})`, () => {})));
      }
    }
    return createWorker(langues, 1, {
      workerPath: `${base()}ocr/worker.min.js`,
      corePath: `${base()}ocr/`,
      langPath: `${base()}ocr/`,
      workerBlobURL: false,
      logger: (m) => { if (m.status === 'recognizing text') suivi(m.progress); },
    });
  })();
  moteur = { langues, worker };
  worker.catch(() => { if (moteur?.worker === worker) moteur = null; });
  return worker;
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

/**
 * Texte de chaque page, dans l'ordre. `avance` : de 0 à 1, avec la page en cours.
 * `langues` : « fra » (par défaut), « fra+eng », « ara »… (les fichiers des langues sont dans public/ocr/).
 */
export async function lirePages(pages: Blob[], avance: (fraction: number, message: string) => void, langues = 'fra'): Promise<string[]> {
  avance(0, 'Préparation de l’outil de lecture');
  const w = await ouvrir(langues);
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
