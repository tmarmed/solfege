// À retenir — vocabulaire français : un vecteur par mot (public/models/aretenir/, voir CREDITS.md).
// Deux mots de sens proche (« pavillon », « lotissement ») ont des vecteurs proches.

import type { Proximite } from './analyse';

export interface Vocabulaire { rangs: Map<string, number>; vecteurs: Int8Array; dim: number }

/** Lit les deux fichiers du vocabulaire (liste des mots, vecteurs sur 8 bits). */
export function lireVocabulaire(mots: string, vecteurs: ArrayBuffer): Vocabulaire {
  const fin = mots.indexOf('\n');
  const dim = Number(mots.slice(0, fin).split(' ')[1]);
  const rangs = new Map<string, number>();
  for (const ligne of mots.slice(fin + 1).split('\n')) {
    const i = ligne.indexOf(' ');
    if (i > 0) rangs.set(ligne.slice(0, i), Number(ligne.slice(i + 1)));
  }
  return { rangs, vecteurs: new Int8Array(vecteurs), dim };
}

/** Proximité de sens entre deux mots : cosinus de leurs vecteurs, ramené entre 0 et 1. */
export function proximiteDe(v: Vocabulaire): Proximite {
  const cache = new Map<string, number | null>();
  return (a, b) => {
    const cle = a < b ? `${a}|${b}` : `${b}|${a}`;
    const connu = cache.get(cle);
    if (connu !== undefined) return connu;
    const ra = v.rangs.get(a), rb = v.rangs.get(b);
    let r: number | null = null;
    if (ra !== undefined && rb !== undefined) {
      let ab = 0, aa = 0, bb = 0;
      for (let i = 0; i < v.dim; i++) {
        const x = v.vecteurs[ra * v.dim + i], y = v.vecteurs[rb * v.dim + i];
        ab += x * y; aa += x * x; bb += y * y;
      }
      r = Math.max(0, ab / Math.sqrt(aa * bb || 1));
    }
    cache.set(cle, r);
    return r;
  };
}
