// Fenêtre de l'Historique pour modifier, réenregistrer, relancer ou refaire un morceau, sans toucher à l'onglet
// « Nouveau » : c'est le même écran (fiche avec ses versions), dans sa propre fenêtre, sur la même fiche.

import { useCallback, useState } from 'react';
import type { SongRecord, SongStorage } from '../socle/types';
import { Fenetre } from '../socle/ui/Fenetre';
import { Nouveau } from './Nouveau';

export type ActionFiche = 'modifier' | 'reenregistrer' | 'relancer' | 'refaire';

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

  return (
    <Fenetre libelle={`Modifier « ${chanson.titre} »`} onFermer={demanderFermeture}>
      <Nouveau
        storage={storage}
        onSongChanged={onChange}
        ouvrir={{ chanson, action }}
        enFenetre={{ onFermer: demanderFermeture, onTermine: onFermer, onOccupe: setOccupe, avis: avertir && occupe ? 'Une analyse est en cours : attendez la fin avant de fermer, sinon elle serait perdue.' : null }}
      />
    </Fenetre>
  );
}
