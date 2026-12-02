// Bouton double d'un fichier : à gauche « voir » ou « écouter », à droite « télécharger ».

import { unlockAudio } from '../browser/playback';

const Oeil = () => (
  <svg className="icone-oeil" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
);
const Lecture = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4" /></svg>
);
const Fleche = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12" /><polyline points="7 10 12 15 17 10" /><path d="M4 19h16" /></svg>
);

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
        {action === 'voir' ? <Oeil /> : <Lecture />}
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
        {occupe ? '…' : <Fleche />}
      </button>
    </span>
  );
}
