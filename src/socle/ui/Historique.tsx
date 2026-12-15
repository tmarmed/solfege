// Onglet « Suivi » (nommé Historique dans le code), commun à toutes les applications : chargement de la liste, bouton
// « Actualiser », rafraîchissement automatique tant qu'un travail est en cours, liste vide, et
// l'en-tête d'une carte (titre, date, statut). Chaque application fournit le contenu de ses cartes.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SongRecord, SongStorage } from '../types';

const RAFRAICHISSEMENT_MS = 3000;

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export interface EtatHistorique<T = SongRecord> {
  elements: T[] | null;
  chargement: boolean;
  erreur: string | null;
  /** Relit la liste ; `discret` : sans roue ni message d'erreur (rafraîchissement automatique). */
  charger: (discret: boolean) => Promise<void>;
  remplacer: (e: T) => void;
  retirer: (id: string) => void;
}

/**
 * La liste du suivi et sa mise à jour.
 * `enCours` : vrai pour un élément dont le travail tourne encore (la liste se relit alors toute seule).
 */
export function useHistorique(storage: SongStorage, refreshKey: number, actif: boolean, enCours: (e: SongRecord) => boolean): EtatHistorique {
  const lire = useCallback(() => storage.listSongs(), [storage]);
  return useListe(lire, refreshKey, actif, enCours);
}

/** Comme `useHistorique`, pour une liste lue ailleurs (ex. un tableur existant) : `lire` donne les éléments, chacun avec un `id`. */
export function useListe<T extends { id: string }>(lire: () => Promise<T[]>, refreshKey: number, actif: boolean, enCours: (e: T) => boolean): EtatHistorique<T> {
  const [elements, setElements] = useState<T[] | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const occupe = useRef(false);

  const charger = useCallback(async (discret: boolean) => {
    if (occupe.current) return;
    occupe.current = true;
    if (!discret) setChargement(true);
    try {
      setElements(await lire());
      setErreur(null);
    } catch (e) {
      // Un rafraîchissement automatique raté ne doit pas masquer la liste déjà affichée.
      if (!discret) setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      occupe.current = false;
      if (!discret) setChargement(false);
    }
  }, [lire]);

  useEffect(() => { void charger(refreshKey > 0); }, [charger, refreshKey]);

  const travail = elements?.some(enCours) ?? false;
  useEffect(() => {
    if (!travail || !actif) return;
    const minuterie = setInterval(() => void charger(true), RAFRAICHISSEMENT_MS);
    return () => clearInterval(minuterie);
  }, [travail, actif, charger]);

  const remplacer = useCallback((e: T) => setElements((liste) => liste?.map((x) => (x.id === e.id ? e : x)) ?? null), []);
  const retirer = useCallback((id: string) => setElements((liste) => liste?.filter((x) => x.id !== id) ?? null), []);
  return { elements, chargement, erreur, charger, remplacer, retirer };
}

interface PropsListe {
  etat: Pick<EtatHistorique<unknown>, 'elements' | 'chargement' | 'erreur' | 'charger'>;
  /** Ce qui s'affiche quand le suivi est vide. */
  vide: { icone: ReactNode; titre: string; texte: string };
  /** Sous le titre (ex. filtres) ; affiché seulement quand la liste a des éléments. */
  entete?: ReactNode;
  /** Les cartes (une par élément) et les fenêtres de l'application. */
  children: ReactNode;
}

export function ListeHistorique({ etat, vide, entete, children }: PropsListe) {
  const { elements, chargement, erreur, charger } = etat;
  return (
    <section className="historique">
      <div className="titre-section">
        <h2>Suivi</h2>
        <button type="button" className="bouton bouton-secondaire" onClick={() => void charger(false)} disabled={chargement}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className={chargement ? 'tourne' : undefined}>
            <path fill="currentColor" d="M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z" />
          </svg>
          Actualiser
        </button>
      </div>
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
      {elements === null && !erreur && <p className="discret centre">Chargement du suivi…</p>}
      {elements !== null && elements.length > 0 && entete}
      {elements !== null && elements.length === 0 && (
        <div className="carte vide">
          {vide.icone}
          <p className="vide-titre">{vide.titre}</p>
          <p className="discret">{vide.texte}</p>
        </div>
      )}
      {children}
    </section>
  );
}

/** En-tête d'une carte du suivi : titre, ligne discrète (date…), statut à droite. */
export function EnteteCarte({ titre, sousTitre, statut, libelle, roue = false }: { titre: string; sousTitre: ReactNode; statut: string; libelle: string; roue?: boolean }) {
  return (
    <header className="chanson-entete">
      <div className="chanson-titres">
        <h3>{titre}</h3>
        <p className="discret petit">{sousTitre}</p>
      </div>
      <span className={`statut statut-${statut}`}>
        {roue && <span className="roue" aria-hidden="true" />}
        {libelle}
      </span>
    </header>
  );
}
