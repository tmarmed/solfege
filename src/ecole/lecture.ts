// École — lire le texte d'une photo (quand l'IA choisie ne lit pas les photos), sur l'appareil.
// La lecture (Tesseract) est la pièce commune du socle : src/socle/navigateur/lecture.ts.

import { lirePages, preparerPhoto } from '../socle/navigateur/lecture';

export { preparerPhoto };

/** Texte d'une photo (une page), en français. */
export async function lirePhoto(photo: Blob): Promise<string> {
  const [t] = await lirePages([await preparerPhoto(photo)], () => {});
  return t;
}
