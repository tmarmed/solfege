// Fenêtre de l'Historique pour modifier, réenregistrer ou relancer un morceau, sans toucher à l'onglet
// « Nouveau » : c'est le même écran (fiche avec ses versions), dans sa propre fenêtre, sur la même fiche.

import { useCallback, useEffect, useState } from 'react';
import type { SongRecord, SongStorage } from '../socle/types';
import { Nouveau } from './Nouveau';

export type ActionFiche = 'modifier' | 'reenregistrer' | 'relancer';

interface Props {
  storage: SongStorage;
  chanson: SongRecord;
  action: ActionFiche;
  onFermer: () => void;
  onChange: () => void;
}

export function FenetreModification({ storage, chanson, action, onFermer, onChange }: Props) {
  const [occupe, setOccupe] = useState(false);
  const [avertir, setAvertir] = useState(false);

  const demanderFermeture = useCallback(() => {
    if (occupe) { setAvertir(true); return; }
    onFermer();
  }, [occupe, onFermer]);

  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') demanderFermeture(); };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [demanderFermeture]);

  useEffect(() => {
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = avant; };
  }, []);

  return (
    <div className="fenetre" role="dialog" aria-modal="true" aria-label={`Modifier « ${chanson.titre} »`}>
      <Nouveau
        storage={storage}
        onSongChanged={onChange}
        ouvrir={{ chanson, action }}
        enFenetre={{ onFermer: demanderFermeture, onTermine: onFermer, onOccupe: setOccupe, avis: avertir && occupe ? 'Une analyse est en cours : attendez la fin avant de fermer, sinon elle serait perdue.' : null }}
      />
    </div>
  );
}
