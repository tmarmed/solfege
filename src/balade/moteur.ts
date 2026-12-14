// Côté page : lecture de la photo, dialogue avec le Web Worker, et passage au format de scène 3D
// (.spz, le format ouvert des « Gaussian splats », lisible par d'autres visionneuses et casques).

import { PackedSplats, setPackedSplat, writeSpz } from '@sparkjsdev/spark';
import { appareil } from '../socle/navigateur/journal';
import type { InfosScene, ImageRgba, SceneSplats } from './scene';
import { tailleDeTravail } from './scene';
import { COTE_MODELE } from './messages';
import type { DemandeScene, ReponseScene } from './messages';

/** Plus grand côté de la photo transformée en 3D : un peu moins sur iPhone (mémoire plus limitée). */
export function coteDeTravail(): number {
  return appareil().ios ? 896 : 1024;
}

export class ErreurScene extends Error {
  etape: string;
  constructor(etape: string, message: string) {
    super(message);
    this.etape = etape;
  }
}

/** Photo → image affichable, dans le bon sens (les photos de téléphone sont souvent tournées). */
export async function lirePhoto(fichier: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  } catch {
    throw new ErreurScene('lecture de la photo', 'Cette photo ne peut pas être lue par le navigateur. Essayez une photo JPEG ou PNG (sur Android, les photos HEIC ne sont pas toujours lisibles).');
  }
}

function pixels(image: ImageBitmap, largeur: number, hauteur: number): ImageRgba {
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = hauteur;
  const ctx = toile.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new ErreurScene('lecture de la photo', 'Le navigateur ne permet pas de lire les pixels de la photo.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, largeur, hauteur);
  const d = ctx.getImageData(0, 0, largeur, hauteur);
  return { data: d.data, width: largeur, height: hauteur };
}

/** Aperçu JPEG de la photo (Historique) : petit, pour s'afficher vite. */
export async function apercu(image: ImageBitmap, cote = 480): Promise<Blob> {
  const t = tailleDeTravail(image.width, image.height, cote);
  const toile = document.createElement('canvas');
  toile.width = t.largeur;
  toile.height = t.hauteur;
  toile.getContext('2d')!.drawImage(image, 0, 0, t.largeur, t.hauteur);
  return new Promise((ok, ko) => toile.toBlob((b) => (b ? ok(b) : ko(new Error('aperçu impossible'))), 'image/jpeg', 0.82));
}

let worker: Worker | null = null;
let occupe = false;

/** Photo → taches 3D (IA de profondeur + construction), dans le Web Worker. */
export function calculerScene(image: ImageBitmap, onProgress: (fraction: number, message: string) => void): Promise<{ scene: SceneSplats; moteur: string }> {
  if (occupe) return Promise.reject(new ErreurScene('démarrage', 'Un autre lieu est déjà en cours de fabrication sur cet appareil : attendez qu’il soit fini.'));
  occupe = true;
  const t = tailleDeTravail(image.width, image.height, coteDeTravail());
  const req: DemandeScene = {
    type: 'scene',
    baseUrl: new URL(import.meta.env.BASE_URL, window.location.href).href,
    photo: pixels(image, t.largeur, t.hauteur),
    carre: pixels(image, COTE_MODELE, COTE_MODELE),
  };
  worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const w = worker;
  return new Promise<{ scene: SceneSplats; moteur: string }>((resolve, reject) => {
    w.onmessage = (ev: MessageEvent<ReponseScene>) => {
      const m = ev.data;
      if (m.type === 'progress') onProgress(m.fraction, m.message);
      else if (m.type === 'done') resolve({ scene: m.scene, moteur: m.moteur });
      else reject(new ErreurScene(m.etape, m.message));
    };
    w.onerror = (e) => {
      worker = null;
      const ou = e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : '';
      reject(new ErreurScene('calcul', `Le module de calcul s’est arrêté : ${e.message || 'erreur inconnue'}${ou}`));
    };
    w.postMessage(req, [req.photo.data.buffer as ArrayBuffer, req.carre.data.buffer as ArrayBuffer]);
  }).finally(() => { occupe = false; });
}

/** Taches calculées → format de rendu de Spark. */
export function versPackedSplats(scene: SceneSplats): PackedSplats {
  const n = scene.nombre;
  const packedArray = new Uint32Array(n * 4);
  const { centres: c, echelles: e, rotations: q, couleurs: col, opacites: a } = scene;
  for (let i = 0; i < n; i++) {
    setPackedSplat(packedArray, i, c[3 * i], c[3 * i + 1], c[3 * i + 2], e[3 * i], e[3 * i + 1], e[3 * i + 2], q[4 * i], q[4 * i + 1], q[4 * i + 2], q[4 * i + 3], a[i], col[3 * i] / 255, col[3 * i + 1] / 255, col[3 * i + 2] / 255);
  }
  return new PackedSplats({ packedArray, numSplats: n });
}

/** Fichier de scène 3D (.spz), compressé : quelques mégaoctets pour un lieu. */
export async function versSpz(splats: PackedSplats): Promise<Blob> {
  const { fileBytes } = await writeSpz(splats, { maxSh: 0 });
  return new Blob([fileBytes as BlobPart], { type: 'application/octet-stream' });
}

/** Ce qui est gardé avec le lieu (fichier « infos.json ») : de quoi régler la visite. */
export interface InfosLieu extends InfosScene {
  /** Moteur de calcul utilisé : « webgpu » (carte graphique) ou « wasm » (processeur). */
  moteur: string;
  /** Taille de la photo d'origine. */
  photo: { largeur: number; hauteur: number };
}
