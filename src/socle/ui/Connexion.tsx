// Écran de connexion : bouton Google + lien vers le mode démo.

import { accesManquant } from '../auth';
import { APPLICATION, ATELIER, ouvrirApplication } from '../application';
import { Logo } from './Logo';

interface Props {
  enCours: boolean;
  erreur: string | null;
  onConnexion: () => void;
  /** Absent : la démo n'est pas proposée sur ce site. */
  onDemo?: () => void;
  /** Session expirée : l'écran s'affiche par-dessus l'application (rien n'est perdu dessous). */
  expiree?: { onAutreCompte: () => void };
}

export function Connexion({ enCours, erreur, onConnexion, onDemo, expiree }: Props) {
  return (
    <div className={expiree ? 'connexion connexion-superposee' : 'connexion'} role={expiree ? 'dialog' : undefined} aria-modal={expiree ? true : undefined} aria-label={expiree ? 'Reconnexion à Google' : undefined}>
      <div className="connexion-carte carte">
        <Logo grand />
        <h1>{APPLICATION.nom}</h1>
        {expiree ? (
          <p className="message message-info">
            {accesManquant()
              ? `Vous êtes déjà connecté, mais ${APPLICATION.nom} a besoin d’une autorisation de plus. Google vous la demande une seule fois.`
              : 'Votre session Google a expiré (Google la limite à une heure). Reconnectez-vous : vous reprendrez là où vous en étiez.'}
          </p>
        ) : (
          <p className="discret">{APPLICATION.accroche}</p>
        )}
        <button type="button" className="bouton bouton-google" onClick={onConnexion} disabled={enCours}>
          <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          {enCours ? 'Connexion…' : 'Se connecter avec Google'}
        </button>
        {erreur && (
          <p className="message message-erreur" role="alert">
            {erreur}
          </p>
        )}
        <p className="discret petit">{APPLICATION.rangement}</p>
        {expiree && erreur && (
          <button type="button" className="lien" onClick={expiree.onAutreCompte}>
            Utiliser un autre compte
          </button>
        )}
        {/* Site qui réunit toutes les applications : on peut revenir à la liste sans se connecter. */}
        {ATELIER && !expiree && (
          <button type="button" className="bouton" onClick={() => ouvrirApplication(null)}>
            Toutes les applications
          </button>
        )}
        {onDemo && !expiree && (
          <button type="button" className="lien" onClick={onDemo}>
            Essayer en mode démo
          </button>
        )}
      </div>
    </div>
  );
}
