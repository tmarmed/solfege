// Fenêtre en plein écran, commune à toutes les applications (« Modifier » depuis l'Historique) :
// le cadre (Échap pour fermer, la page derrière ne défile plus) et son en-tête (titre, croix).

import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { IconeFermer } from './Icones';

/** `feuille` : sur grand écran, une feuille centrée sur un fond assombri (comme l'assistant de Président) ; plein écran sur téléphone. */
export function Fenetre({ libelle, onFermer, feuille, children }: { libelle: string; onFermer: () => void; feuille?: boolean; children: ReactNode }) {
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') onFermer(); };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [onFermer]);

  useEffect(() => {
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = avant; };
  }, []);

  if (feuille) {
    return (
      <div className="fenetre fenetre-fond" role="dialog" aria-modal="true" aria-label={libelle}>
        <div className="fenetre-feuille">{children}</div>
      </div>
    );
  }
  return <div className="fenetre" role="dialog" aria-modal="true" aria-label={libelle}>{children}</div>;
}

/** En-tête : titre à gauche, `milieu` (navette des versions…) au centre, croix à droite ; puis l'avis éventuel. */
export function EnteteFenetre({ titre, milieu, avis, onFermer }: { titre: string; milieu?: ReactNode; avis?: string | null; onFermer: () => void }) {
  return (
    <>
      <div className="fenetre-entete">
        <span className="fenetre-titre">{titre}</span>
        {milieu}
        <button type="button" className="visio-bouton-carre fenetre-fermer" aria-label="Fermer" onClick={onFermer}>
          <IconeFermer />
        </button>
      </div>
      {avis && <p className="message message-info fenetre-avis" role="alert">{avis}</p>}
    </>
  );
}
