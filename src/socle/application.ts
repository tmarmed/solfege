// Le contrat entre le socle et ses applications.
// Le socle fournit : la connexion Google, l'en-tête et les onglets Nouveau / Historique, le stockage
// (historique dans un Google Sheet, fichiers dans le compte Google, mode démo), les composants communs.
// Chaque application fournit : son nom, son logo, ses deux écrans et ses dossiers (src/applications.tsx).
// Une compilation publie une seule application : VITE_APPLICATION=balade (par défaut : solfege).
// En développement, `?app=balade` dans l'adresse choisit l'application.

import type { ComponentType, ReactNode } from 'react';
import { APPLICATIONS } from '../applications';
import type { SongStorage } from './types';

/** Ce que le socle donne à l'écran « Nouveau » d'une application. */
export interface PropsEcranNouveau {
  storage: SongStorage;
  /** À appeler quand un élément de l'historique a été créé ou modifié. */
  onSongChanged: () => void;
  onVoirHistorique?: () => void;
  /** Élément qui vient de s'ouvrir dans une fenêtre de l'Historique : l'onglet Nouveau le lâche s'il l'affichait. */
  ouvertAilleurs?: string | null;
}

/** Ce que le socle donne à l'écran « Historique » d'une application. */
export interface PropsEcranHistorique {
  storage: SongStorage;
  /** Change à chaque fois que l'onglet « Nouveau » a modifié un élément. */
  refreshKey: number;
  /** Prévient qu'un élément s'ouvre dans une fenêtre de modification. */
  onOuvertureFiche?: (id: string) => void;
  /** Vrai quand l'onglet est affiché (pas de rafraîchissement automatique sinon). */
  actif?: boolean;
}

type Paresseux<P> = () => Promise<{ default: ComponentType<P> }>;

export interface Application {
  id: string;
  nom: string;
  /** Phrase d'accueil de l'écran de connexion. */
  accroche: string;
  /** Ce qui est rangé dans le compte Google (écran de connexion). */
  rangement: string;
  /** Préfixe des clés gardées sur l'appareil et des propriétés des fichiers Google. */
  prefixe: string;
  /** Dossier et tableur créés dans le compte Google. */
  dossier: string;
  tableur: string;
  /** Dossier des exemples du mode démo (fichiers statiques de public/). */
  exemples: string;
  /** Dessin du logo, en blanc, dans un carré de 64 × 64 (contenu d'un <svg>). */
  logo: ReactNode;
  /** Les deux écrans, chargés seulement pour l'application publiée. */
  ecrans: { Nouveau: Paresseux<PropsEcranNouveau>; Historique: Paresseux<PropsEcranHistorique> };
  /** Facultatif : à faire une fois après la connexion Google (ex. déposer un exemple). */
  premiereConnexion?: (storage: SongStorage, email: string, onChange: () => void) => Promise<void>;
}

export type IdApplication = keyof typeof APPLICATIONS;

function choisir(): IdApplication {
  const ids = Object.keys(APPLICATIONS) as IdApplication[];
  const env = (import.meta.env.VITE_APPLICATION ?? '').trim().toLowerCase() as IdApplication;
  if (ids.includes(env)) return env;
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    const demande = new URLSearchParams(window.location.search).get('app') as IdApplication | null;
    if (demande && ids.includes(demande)) return demande;
  }
  return 'solfege';
}

export const APPLICATION: Application = APPLICATIONS[choisir()];
