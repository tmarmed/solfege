// Fenêtre de confirmation, commune à toutes les suppressions et à « Finaliser ».

import { useEffect, useRef } from 'react';

interface Props {
  titre: string;
  texte: string;
  bouton: string;
  /** Rouge pour une suppression, vert pour finaliser. */
  genre: 'danger' | 'valider';
  occupe?: boolean;
  onConfirmer: () => void;
  onAnnuler: () => void;
}

export function Confirmation({ titre, texte, bouton, genre, occupe, onConfirmer, onAnnuler }: Props) {
  const annuler = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    annuler.current?.focus();
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape' && !occupe) { e.stopPropagation(); onAnnuler(); } };
    window.addEventListener('keydown', touche, true);
    return () => window.removeEventListener('keydown', touche, true);
  }, [occupe, onAnnuler]);
  return (
    <div className="confirmation-fond">
      <div className="confirmation-boite" role="alertdialog" aria-modal="true" aria-label={titre}>
        <h2>{titre}</h2>
        <p>{texte}</p>
        <div className="confirmation-boutons">
          <button type="button" className="bouton bouton-secondaire" ref={annuler} onClick={onAnnuler} disabled={occupe}>Annuler</button>
          <button type="button" className={genre === 'danger' ? 'bouton bouton-danger' : 'bouton bouton-valider'} onClick={onConfirmer} disabled={occupe}>
            {occupe ? 'Un instant…' : bouton}
          </button>
        </div>
      </div>
    </div>
  );
}
