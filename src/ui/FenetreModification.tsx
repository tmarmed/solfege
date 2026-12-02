// Fenêtre de l'Historique pour modifier, réenregistrer ou relancer un morceau, sans toucher à l'onglet
// « Nouveau » : c'est le même écran, dans sa propre fenêtre, qui met à jour la même fiche.

import { useEffect, useRef, useState } from 'react';
import type { SongRecord, SongStorage } from '../types';
import { Nouveau } from './Nouveau';

interface Props {
  storage: SongStorage;
  chanson: SongRecord;
  action: 'modifier' | 'relancer';
  onFermer: () => void;
  onChange: () => void;
}

export function FenetreModification({ storage, chanson, action, onFermer, onChange }: Props) {
  const [occupe, setOccupe] = useState(false);
  const [avertir, setAvertir] = useState(false);
  const fermer = useRef<HTMLButtonElement>(null);

  const demanderFermeture = () => {
    if (occupe) { setAvertir(true); return; }
    onFermer();
  };

  useEffect(() => {
    fermer.current?.focus();
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') demanderFermeture(); };
    window.addEventListener('keydown', touche);
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', touche); document.body.style.overflow = avant; };
  });

  return (
    <div className="fenetre" role="dialog" aria-modal="true" aria-label={`Modifier « ${chanson.titre} »`}>
      <div className="fenetre-entete">
        <div className="fenetre-titres">
          <span className="fenetre-titre">{action === 'relancer' ? 'Relancer' : 'Modifier'} « {chanson.titre} »</span>
          <span className="discret petit">La même fiche est mise à jour : même ligne du Sheet, même dossier Drive.</span>
        </div>
        <button type="button" className="visio-bouton-carre fenetre-fermer" aria-label="Fermer" ref={fermer} onClick={demanderFermeture}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></svg>
        </button>
      </div>
      {avertir && occupe && (
        <p className="message message-info fenetre-avis" role="alert">Une analyse est en cours : attendez la fin avant de fermer, sinon elle serait perdue.</p>
      )}
      <div className="fenetre-corps">
        <Nouveau
          storage={storage}
          onSongChanged={onChange}
          modifier={action === 'modifier' ? chanson : null}
          relance={action === 'relancer' ? chanson : null}
          enFenetre={{ onFermer, onOccupe: setOccupe }}
        />
      </div>
    </div>
  );
}
