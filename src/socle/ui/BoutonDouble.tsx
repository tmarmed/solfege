// Bouton double d'un fichier : à gauche « voir » ou « écouter », à droite « télécharger ».

import { unlockAudio } from '../navigateur/playback';
import { IconeLecture, IconeOeil, IconeTelecharger } from './Icones';

interface Props {
  libelle: string;
  action: 'voir' | 'ecouter';
  /** Pour les lecteurs d'écran : de quel instrument il s'agit. */
  pour: string;
  onOuvrir: () => void;
  onTelecharger: () => void;
  occupe?: boolean;
}

export function BoutonDouble({ libelle, action, pour, onOuvrir, onTelecharger, occupe }: Props) {
  return (
    <span className="bouton-double">
      <button
        type="button"
        className="bouton-double-principal"
        onClick={() => {
          // Le son doit être autorisé pendant le clic, avant tout chargement (Safari, iPhone).
          if (action === 'ecouter') unlockAudio();
          onOuvrir();
        }}
        aria-label={`${action === 'voir' ? 'Voir' : 'Écouter'} ${libelle} — ${pour}`}
        title={action === 'voir' ? 'Voir en plein écran' : 'Écouter'}
      >
        {action === 'voir' ? <IconeOeil className="icone-oeil" /> : <IconeLecture />}
        {libelle}
      </button>
      <span className="bouton-double-separateur" aria-hidden="true" />
      <button
        type="button"
        className="bouton-double-telecharger"
        onClick={onTelecharger}
        disabled={occupe}
        aria-label={`Télécharger ${libelle} — ${pour}`}
        title="Télécharger"
      >
        {occupe ? '…' : <IconeTelecharger />}
      </button>
    </span>
  );
}
