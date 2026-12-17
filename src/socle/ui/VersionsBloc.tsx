// Barre de versions d'un bloc, commune à toutes les applications (un résultat entier ou une seule partie) :
// navette « Version X sur N », demande libre à l'IA pour ce bloc (« Régénérer »), et, s'il y a plusieurs
// versions, « Supprimer cette version » / « Garder cette version ». L'application fournit l'appel à l'IA.

import { useState } from 'react';
import { heureDeVersion, texteSuppressionVersion } from '../versions';
import { Confirmation } from './Confirmation';
import type { Versionne } from '../versionsBloc';
import { Navette } from './Navette';

interface Props<T> {
  etat: Versionne<T>;
  /** « ce bloc », « ce cours »… */
  quoi: string;
  onAller: (position: number) => void;
  /** Régénère le bloc selon la demande (vide = refaire sans consigne) ; la promesse se termine quand la version est ajoutée. */
  onRegenerer?: (demande: string) => Promise<void>;
  onSupprimer?: () => void;
  onGarder?: () => void;
  occupe?: boolean;
}

export function VersionsBloc<T>({ etat, quoi, onAller, onRegenerer, onSupprimer, onGarder, occupe }: Props<T>) {
  const [demande, setDemande] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirmer, setConfirmer] = useState<'supprimer' | 'garder' | null>(null);
  const v = etat.versions[etat.active];
  const plusieurs = etat.versions.length > 1;
  const regenerer = async () => {
    if (!onRegenerer) return;
    setEnCours(true);
    setErreur(null);
    try {
      await onRegenerer(demande.trim());
      setDemande('');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      setEnCours(false);
    }
  };
  const bloque = occupe || enCours;
  return (
    <div className="versions-bloc">
      <Navette position={etat.active + 1} total={etat.versions.length} detail={`${heureDeVersion(v.date)} · ${v.origine}`} onAller={(p) => onAller(p - 1)} desactive={bloque} libelle={`Versions de ${quoi}`} />
      {onRegenerer && (
        <label className="etiquette-president">Demande à l’IA pour {quoi}
          <textarea className="champ-president" rows={2} placeholder="Ex. : découpe en sous-parties, ajoute les unités, explique plus simplement…" value={demande} onChange={(e) => setDemande(e.target.value)} disabled={bloque} />
        </label>
      )}
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
      <div className="versions-bloc-boutons">
        {onRegenerer && <button type="button" className="bouton" disabled={bloque} onClick={() => void regenerer()}>{enCours ? <><span className="roue" aria-hidden="true" /> L’IA travaille…</> : 'Régénérer'}</button>}
        {plusieurs && onGarder && <button type="button" className="bouton bouton-secondaire" disabled={bloque} onClick={() => setConfirmer('garder')}>Garder cette version</button>}
        {plusieurs && onSupprimer && <button type="button" className="bouton bouton-secondaire bouton-danger-texte" disabled={bloque} onClick={() => setConfirmer('supprimer')}>Supprimer cette version</button>}
      </div>
      {confirmer && (
        <Confirmation
          titre={confirmer === 'supprimer' ? 'Supprimer cette version ?' : 'Garder cette version ?'}
          texte={confirmer === 'supprimer'
            ? texteSuppressionVersion(etat.active + 1, etat.versions.length - 1)
            : `Elle devient la seule version de ${quoi}. ${etat.versions.length > 2 ? `Les ${etat.versions.length - 1} autres versions seront supprimées` : 'L’autre version sera supprimée'} définitivement : on ne pourra pas les récupérer.`}
          bouton={confirmer === 'supprimer' ? 'Supprimer la version' : 'Garder cette version'}
          genre={confirmer === 'supprimer' ? 'danger' : 'valider'}
          onConfirmer={() => { if (confirmer === 'supprimer') onSupprimer?.(); else onGarder?.(); setConfirmer(null); }}
          onAnnuler={() => setConfirmer(null)}
        />
      )}
    </div>
  );
}
