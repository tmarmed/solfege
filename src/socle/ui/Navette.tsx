// Navette des versions, en haut de l'écran de modification : « ‹  Version 2 sur 4  › ».

import { IconeDroite, IconeGauche } from './Icones';

interface Props {
  /** Position de la version affichée, à partir de 1. */
  position: number;
  total: number;
  /** Petite ligne sous le numéro : heure et origine de la version. */
  detail?: string;
  onAller: (position: number) => void;
  desactive?: boolean;
  /** Nom du groupe pour les lecteurs d'écran (« Versions du morceau », « Versions de ce bloc »…). */
  libelle?: string;
}

export function Navette({ position, total, detail, onAller, desactive, libelle = 'Versions du morceau' }: Props) {
  return (
    <div className="navette" role="group" aria-label={libelle}>
      <button type="button" className="navette-fleche" aria-label="Version précédente" disabled={desactive || position <= 1} onClick={() => onAller(position - 1)}>
        <IconeGauche />
      </button>
      <div className="navette-texte" aria-live="polite">
        <strong>Version {position} sur {total}</strong>
        {detail && <span>{detail}</span>}
      </div>
      <button type="button" className="navette-fleche" aria-label="Version suivante" disabled={desactive || position >= total} onClick={() => onAller(position + 1)}>
        <IconeDroite />
      </button>
    </div>
  );
}
