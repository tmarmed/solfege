// Messages échangés entre la page et le Web Worker de Balade (sans code : rien de lourd n'est importé).

import type { ImageRgba, SceneSplats } from './scene';

/** Côté de l'image attendue par le modèle Depth Anything V2 (carré). */
export const COTE_MODELE = 518;

export interface DemandeScene {
  type: 'scene';
  baseUrl: string;
  /** Photo à la taille de travail. */
  photo: ImageRgba;
  /** Photo réduite au carré 518 × 518 pour le modèle. */
  carre: ImageRgba;
}

export type ReponseScene =
  | { type: 'progress'; fraction: number; message: string }
  | { type: 'done'; scene: SceneSplats; moteur: string; profondeur: Float32Array }
  | { type: 'error'; message: string; etape: string };
