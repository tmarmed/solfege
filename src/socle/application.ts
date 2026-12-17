// Le contrat entre le socle et ses applications.
// Le socle fournit : la connexion Google, l'en-tête et les onglets Nouveau / Suivi, le stockage
// (historique dans un Google Sheet, fichiers dans le compte Google, mode démo), les composants communs.
// Chaque application fournit : son nom, son logo, ses deux écrans et ses dossiers (src/applications.tsx).
// Une compilation publie une seule application (VITE_APPLICATION=balade), ou toutes
// (VITE_APPLICATION absent ou « atelier ») : une page d'accueil les présente, et l'adresse dit laquelle
// est ouverte (#solfege, #balade, #ecole). En développement, `?app=balade` choisit aussi l'application.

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

/** Ce que le socle donne à l'écran « Suivi » d'une application (nommé Historique dans le code). */
export interface PropsEcranHistorique {
  storage: SongStorage;
  /** Change à chaque fois que l'onglet « Nouveau » a modifié un élément. */
  refreshKey: number;
  /** Prévient qu'un élément s'ouvre dans une fenêtre de modification. */
  onOuvertureFiche?: (id: string) => void;
  /** Vrai quand l'onglet est affiché (pas de rafraîchissement automatique sinon). */
  actif?: boolean;
  /** Ouvre l'onglet « Nouveau » (bouton flottant « + »). */
  onVoirNouveau?: () => void;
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
  /** Sa carte sur la page d'accueil : titre et phrase qui dit ce qu'on obtient. */
  accueil: { titre: string; texte: string };
  /** Facultatif : accès Google en plus de ceux du socle (séparés par des espaces), ex. lire un tableur existant. */
  scopes?: string;
  /** Vrai si l'application se sert d'une IA : son choix apparaît dans « Mon compte ». */
  ia?: boolean;
  /** Facultatif : à faire une fois après la connexion Google (ex. déposer un exemple). */
  premiereConnexion?: (storage: SongStorage, email: string, onChange: () => void) => Promise<void>;
}

export type IdApplication = keyof typeof APPLICATIONS;

const IDS = Object.keys(APPLICATIONS) as IdApplication[];
const SEULE = (import.meta.env.VITE_APPLICATION ?? '').trim().toLowerCase() as IdApplication;

/** Vrai quand ce site présente toutes les applications, avec la page d'accueil. */
export const ATELIER: boolean = !IDS.includes(SEULE);

/** L'application demandée par l'adresse (#balade ; en développement aussi ?app=balade), ou null. */
function demandee(): IdApplication | null {
  if (typeof window === 'undefined') return null;
  const ancre = window.location.hash.replace(/^#/, '') as IdApplication;
  if (IDS.includes(ancre)) return ancre;
  if (import.meta.env.DEV) {
    const app = new URLSearchParams(window.location.search).get('app') as IdApplication | null;
    if (app && IDS.includes(app)) return app;
  }
  return null;
}

const CHOISIE: IdApplication | null = ATELIER ? demandee() : SEULE;

/** Vrai quand il faut montrer la page d'accueil (aucune application choisie). */
export const ACCUEIL: boolean = ATELIER && CHOISIE === null;

/** L'application ouverte (sur la page d'accueil : la première, sans effet, rien n'y est chargé). */
export const APPLICATION: Application = APPLICATIONS[CHOISIE ?? 'solfege'];

/** Ouvre une application, ou la page d'accueil (`null`). La page repart de zéro : chaque application a ses réglages. */
export function ouvrirApplication(id: IdApplication | null): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('app');
  url.hash = id ?? '';
  window.location.assign(url.href);
  // Changer seulement l'ancre ne recharge pas la page : on la recharge (voir main.tsx).
}
