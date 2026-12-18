// Karaoké : la chanson est séparée en 4 pistes (HTDemucs, le même modèle que Solfège), puis rendue en
// « musique sans la voix + voix seule », ou en 4 pistes.

import { calculer } from '../calcul';
import type { ExecutionService, FichierProduit } from '../types';
import { decoderSon, duree, wav } from '../outils';

const FREQUENCE = 44100;
type Pistes = { vocals: Float32Array[]; drums: Float32Array[]; bass: Float32Array[]; other: Float32Array[] };

const stereo = (c: Float32Array[]) => (c.length === 1 ? [c[0], c[0]] : c);
const vide = (c: Float32Array[]) => !c.some((x) => x.some((v) => Math.abs(v) > 0.01));

function somme(pistes: Float32Array[][]): Float32Array[] {
  return [0, 1].map((k) => {
    const n = pistes[0][k].length, s = new Float32Array(n);
    for (const p of pistes) { const c = p[k] ?? p[0]; for (let i = 0; i < n; i++) s[i] += c[i]; }
    return s;
  });
}

/** Évite la saturation : la crête est ramenée à 0,89 si elle dépasse. */
function limiter(c: Float32Array[]): Float32Array[] {
  let crete = 0;
  for (const x of c) for (let i = 0; i < x.length; i++) crete = Math.max(crete, Math.abs(x[i]));
  if (crete > 0.89) for (const x of c) for (let i = 0; i < x.length; i++) x[i] *= 0.89 / crete;
  return c;
}

export const executer: ExecutionService = async ({ entrees, reglages, avancer }) => {
  avancer(0, 'Lecture de la chanson');
  const son = await decoderSon(entrees[0], 2, FREQUENCE);
  const p = await calculer<Pistes>({ type: 'karaoke', canaux: son.canaux }, son.canaux.map((c) => c.buffer), (f, m) => avancer(0.02 + 0.9 * f, m));
  avancer(0.95, 'Création des fichiers audio');
  const fichiers: FichierProduit[] = [];
  const ajouter = (nom: string, libelle: string, c: Float32Array[]) => { if (!vide(c)) fichiers.push({ nom, libelle, blob: wav(limiter(c.map((x) => new Float32Array(x))), FREQUENCE) }); };
  const voix = stereo(p.vocals);
  if (reglages.pistes === 'quatre') {
    ajouter('voix.wav', 'Voix', voix);
    ajouter('batterie.wav', 'Batterie', stereo(p.drums));
    ajouter('basse.wav', 'Basse', stereo(p.bass));
    ajouter('autres.wav', 'Autres instruments', stereo(p.other));
  } else {
    ajouter('musique-sans-voix.wav', 'Musique sans la voix', somme([stereo(p.drums), stereo(p.bass), stereo(p.other)]));
    ajouter('voix.wav', 'Voix seule', voix);
  }
  if (!fichiers.length) throw new Error('Aucun son n’a été trouvé dans ce fichier : il est peut-être silencieux.');
  return { fichiers, infos: { Durée: duree(son.duree), Pistes: String(fichiers.length) } };
};
