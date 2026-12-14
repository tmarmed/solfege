// Les résultats d'un élément (partition, lieu en 3D, fiche, photo, audio…), communs à toutes les
// applications : un bouton par sortie, autant qu'il y en a. Chaque bouton ouvre la sortie (« voir » ou
// « écouter ») et, si elle se télécharge, porte aussi le bouton de téléchargement.
// L'application décrit seulement ses sorties ; l'aspect et le comportement sont les mêmes partout.

import { BoutonDouble } from './BoutonDouble';

export interface Sortie {
  /** Identifiant stable dans la liste (nom du fichier, par exemple). */
  cle: string;
  /** Texte du bouton : « PDF », « Lieu en 3D », « Fiche du cours », « Exercice 1 »… */
  libelle: string;
  /** « voir » : s'ouvre à l'écran ; « ecouter » : se joue (le son est autorisé pendant le clic). */
  action: 'voir' | 'ecouter';
  onOuvrir: () => void;
  /** Absent : la sortie ne se télécharge pas (elle s'ouvre seulement). */
  onTelecharger?: () => void;
  /** Vrai pendant son téléchargement. */
  occupe?: boolean;
}

/** `pour` : de quoi ce sont les résultats (titre du morceau, nom de l'instrument…), pour les lecteurs d'écran. */
export function Resultats({ pour, sorties }: { pour: string; sorties: Sortie[] }) {
  if (!sorties.length) return null;
  return (
    <span className="fichiers-boutons">
      {sorties.map((s) => (
        <BoutonDouble key={s.cle} libelle={s.libelle} action={s.action} pour={pour} onOuvrir={s.onOuvrir} onTelecharger={s.onTelecharger} occupe={s.occupe} />
      ))}
    </span>
  );
}
